import {
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { huellaRefreshToken, refreshTokenCoincide } from './refresh-token.util';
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
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly saml: SamlService,
  ) {}

  async login(email: string, password: string, ip?: string) {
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
      // Misma respuesta y mismo coste que una contraseña errónea: un mensaje distinto ("cuenta
      // bloqueada") confirmaría que el correo existe. El bloqueo queda en el log para quien administra.
      await bcrypt.compare(password, HASH_SENUELO);
      this.logger.warn(`Intento de login sobre la cuenta ${usuario.id} bloqueada hasta ${usuario.bloqueadoHasta.toISOString()} (ip ${ip ?? 'desconocida'})`);
      throw new UnauthorizedException('Credenciales inválidas');
    }

    // El bloqueo ya venció: se parte de cero. Si no, el contador se quedaba en el máximo y un solo
    // fallo más volvía a bloquear 15 minutos.
    if (usuario.bloqueadoHasta) {
      await this.prisma.usuarioSistema.update({
        where: { id: usuario.id },
        data: { intentosFallidos: 0, bloqueadoHasta: null },
      });
      usuario.intentosFallidos = 0;
      usuario.bloqueadoHasta = null;
    }

    // Cuenta solo-SAML: mismo mensaje y coste de bcrypt que una contraseña errónea, para no revelar el tipo de cuenta.
    if (!usuario.passwordHash) {
      await bcrypt.compare(password, HASH_SENUELO);
      throw new UnauthorizedException('Credenciales inválidas');
    }
    if (!this.saml.localHabilitado()) {
      throw new UnauthorizedException('El acceso local está deshabilitado; usa el inicio de sesión corporativo.');
    }

    const passwordValida = await bcrypt.compare(password, usuario.passwordHash);

    if (!passwordValida) {
      await this.registrarIntentoFallido(usuario.id, ip);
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
   * Login SAML ya validado por el IdP: busca por NameID y, la primera vez, vincula por correo.
   * Sin cuenta, solo crea usuario con SAML_AUTO_PROVISION=true (rol SAML_DEFAULT_ROLE).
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

  private async registrarIntentoFallido(usuarioId: number, ip?: string) {
    // Incremento atómico en la base: con `intentos + 1` calculado en memoria, varias peticiones en
    // paralelo leían el mismo valor y adivinaban más de MAX_INTENTOS_FALLIDOS contraseñas antes del bloqueo.
    const { intentosFallidos } = await this.prisma.usuarioSistema.update({
      where: { id: usuarioId },
      data: { intentosFallidos: { increment: 1 } },
      select: { intentosFallidos: true },
    });

    if (intentosFallidos >= MAX_INTENTOS_FALLIDOS) {
      await this.prisma.usuarioSistema.update({
        where: { id: usuarioId },
        data: { bloqueadoHasta: new Date(Date.now() + MINUTOS_BLOQUEO * 60_000) },
      });
      this.logger.warn(`Cuenta ${usuarioId} bloqueada ${MINUTOS_BLOQUEO} min tras ${intentosFallidos} intentos fallidos (ip ${ip ?? 'desconocida'})`);
    }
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

    // El refresh token se guarda como huella en BD (no en claro), y debe ser EXACTAMENTE el último
    // emitido: cada refresh/login invalida el anterior. Una huella bcrypt heredada no coincide y fuerza
    // un nuevo login.
    if (!refreshTokenCoincide(refreshToken, usuario.refreshTokenHash)) {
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
      expiresIn: this.config.get<string>('JWT_ACCESS_EXPIRES_IN') as JwtSignOptions['expiresIn'],
    });

    const refreshToken = this.jwt.sign(payload, {
      secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: this.config.get<string>('JWT_REFRESH_EXPIRES_IN') as JwtSignOptions['expiresIn'],
    });

    const refreshTokenHash = huellaRefreshToken(refreshToken);
    await this.prisma.usuarioSistema.update({
      where: { id },
      data: { refreshTokenHash },
    });

    return { accessToken, refreshToken };
  }
}
