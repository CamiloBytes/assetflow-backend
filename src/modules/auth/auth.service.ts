import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { PerfilSaml, SamlService } from './saml.service';

const MAX_INTENTOS_FALLIDOS = 5;
const MINUTOS_BLOQUEO = 15;

// bcrypt con el mismo factor de coste que usa el seed, pero sobre una contraseña que nadie
// conoce. Sirve para que `login` ejecute un `compare` real aunque el usuario no exista: sin
// esto, un email inexistente respondía en milisegundos y uno existente tardaba el coste de
// bcrypt, y esa diferencia de tiempo ya es enumeración de cuentas.
const HASH_SENUELO = bcrypt.hashSync('aqi-assesflow-senuelo-nunca-coincide', 10);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly saml: SamlService,
  ) {}

  async login(email: string, password: string) {
    const usuario = await this.prisma.usuarioSistema.findUnique({
      where: { email },
      include: { rol: true },
    });

    // Mensaje genérico a propósito: no revelamos si el email existe o no.
    if (!usuario || !usuario.estado) {
      // Se gasta el mismo bcrypt que con usuario real, para que el tiempo de respuesta no
      // distinga "el email no existe" de "la contraseña no coincide".
      await bcrypt.compare(password, HASH_SENUELO);
      throw new UnauthorizedException('Credenciales inválidas');
    }

    if (usuario.bloqueadoHasta && usuario.bloqueadoHasta > new Date()) {
      throw new UnauthorizedException(
        `Cuenta bloqueada temporalmente. Intenta de nuevo después de ${usuario.bloqueadoHasta.toLocaleTimeString()}`,
      );
    }

    // Cuenta SAML-only (sin contraseña local): no puede entrar por aquí. Mismo mensaje genérico
    // y mismo coste de bcrypt que una contraseña errónea, para no revelar el tipo de cuenta.
    if (!usuario.passwordHash) {
      await bcrypt.compare(password, HASH_SENUELO);
      throw new UnauthorizedException('Credenciales inválidas');
    }
    if (!this.saml.localHabilitado()) {
      throw new UnauthorizedException('El acceso local está deshabilitado; usa el inicio de sesión corporativo.');
    }

    const passwordValida = await bcrypt.compare(password, usuario.passwordHash);

    if (!passwordValida) {
      await this.registrarIntentoFallido(usuario.id, usuario.intentosFallidos);
      throw new UnauthorizedException('Credenciales inválidas');
    }

    // login correcto: reseteamos contador de intentos fallidos
    await this.prisma.usuarioSistema.update({
      where: { id: usuario.id },
      data: { intentosFallidos: 0, bloqueadoHasta: null },
    });

    return this.emitirTokens(usuario.id, usuario.email, usuario.rol.nombre);
  }

  /**
   * Login por SAML ya validado por el IdP. Se busca primero por NameID (estable) y, si es la
   * primera vez, por correo: así una cuenta local existente se vincula sin duplicar el usuario ni
   * perder su rol/permisos. Si no existe, solo se crea cuando SAML_AUTO_PROVISION=true y con el
   * rol de SAML_DEFAULT_ROLE (por defecto INVITADO, solo lectura).
   */
  async loginConSaml(perfil: PerfilSaml) {
    let usuario = await this.prisma.usuarioSistema.findUnique({
      where: { samlNameId: perfil.nameId },
      include: { rol: true },
    });

    if (!usuario) {
      const porCorreo = await this.prisma.usuarioSistema.findFirst({
        where: { email: { equals: perfil.email, mode: 'insensitive' } },
        include: { rol: true },
      });
      if (porCorreo) {
        if (porCorreo.samlNameId && porCorreo.samlNameId !== perfil.nameId) {
          throw new UnauthorizedException('Esta cuenta ya está vinculada a otra identidad corporativa.');
        }
        usuario = await this.prisma.usuarioSistema.update({
          where: { id: porCorreo.id },
          data: { samlNameId: perfil.nameId },
          include: { rol: true },
        });
      } else if (this.config.get<string>('SAML_AUTO_PROVISION') === 'true') {
        const nombreRol = this.config.get<string>('SAML_DEFAULT_ROLE') ?? 'INVITADO';
        const rol = await this.prisma.rol.findUnique({ where: { nombre: nombreRol as never } });
        if (!rol) throw new UnauthorizedException('El rol por defecto para SAML no existe.');
        usuario = await this.prisma.usuarioSistema.create({
          data: {
            email: perfil.email,
            nombre: perfil.nombre ?? null,
            passwordHash: null,
            proveedorAuth: 'SAML',
            samlNameId: perfil.nameId,
            idRol: rol.id,
          },
          include: { rol: true },
        });
      } else {
        throw new UnauthorizedException('Tu usuario no está registrado en el sistema. Solicita acceso al administrador.');
      }
    }

    if (!usuario.estado) throw new UnauthorizedException('Usuario inactivo o inexistente');
    return this.emitirTokens(usuario.id, usuario.email, usuario.rol.nombre);
  }

  private async registrarIntentoFallido(usuarioId: number, intentosActuales: number) {
    const intentos = intentosActuales + 1;
    const data: { intentosFallidos: number; bloqueadoHasta?: Date } = {
      intentosFallidos: intentos,
    };

    if (intentos >= MAX_INTENTOS_FALLIDOS) {
      data.bloqueadoHasta = new Date(Date.now() + MINUTOS_BLOQUEO * 60_000);
    }

    await this.prisma.usuarioSistema.update({ where: { id: usuarioId }, data });
  }

  async refresh(refreshToken: string) {
    let payload: { sub: number };
    try {
      payload = this.jwt.verify(refreshToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }

    const usuario = await this.prisma.usuarioSistema.findUnique({
      where: { id: payload.sub },
      include: { rol: true },
    });

    if (!usuario || !usuario.estado || !usuario.refreshTokenHash) {
      throw new UnauthorizedException('Sesión inválida');
    }

    // el refresh token se guarda hasheado en BD, igual que una contraseña,
    // así si la BD se filtra no se pueden generar sesiones nuevas con esos valores.
    const coincide = await bcrypt.compare(refreshToken, usuario.refreshTokenHash);
    if (!coincide) {
      throw new UnauthorizedException('Sesión inválida');
    }

    return this.emitirTokens(usuario.id, usuario.email, usuario.rol.nombre);
  }

  async logout(usuarioId: number) {
    await this.prisma.usuarioSistema.update({
      where: { id: usuarioId },
      data: { refreshTokenHash: null },
    });
  }

  /**
   * Decodifica el `accessToken` que este mismo servicio acaba de firmar, para devolver
   * `{id, email, rol}` en el body de login/refresh sin volver a golpear la base de datos y sin
   * jamás mandar el JWT crudo al cliente.
   */
  decodificarUsuario(accessToken: string): { id: number; email: string; rol: string } {
    const payload = this.jwt.verify<{ sub: number; email: string; rol: string }>(accessToken, {
      secret: this.config.get<string>('JWT_ACCESS_SECRET'),
    });
    return { id: payload.sub, email: payload.email, rol: payload.rol };
  }

  private async emitirTokens(id: number, email: string, rol: string) {
    const payload = { sub: id, email, rol };

    const accessToken = this.jwt.sign(payload, {
      secret: this.config.get<string>('JWT_ACCESS_SECRET'),
      expiresIn: this.config.get<string>('JWT_ACCESS_EXPIRES_IN'),
    });

    const refreshToken = this.jwt.sign(payload, {
      secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: this.config.get<string>('JWT_REFRESH_EXPIRES_IN'),
    });

    const refreshTokenHash = await bcrypt.hash(refreshToken, 10);
    await this.prisma.usuarioSistema.update({
      where: { id },
      data: { refreshTokenHash },
    });

    return { accessToken, refreshToken };
  }
}
