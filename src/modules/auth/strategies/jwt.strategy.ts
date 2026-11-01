import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../../prisma/prisma.service';
import { ACCESS_TOKEN_COOKIE } from '../cookies.util';

export interface JwtPayload {
  sub: number;
  email: string;
  rol: string;
}

// La cookie HttpOnly es el ÚNICO mecanismo: el frontend web nunca ve el token. No se acepta el header
// Authorization: el login no entrega el JWT en el body, así que ningún cliente legítimo lo tiene, y un
// segundo canal de entrada solo ampliaba la superficie (tokens pegados en scripts, logs de proxies...).
// Para probar con curl se usa un cookie jar (ver DEPLOYMENT.md).
function extraerDeCookie(req: Request): string | null {
  return req.cookies?.[ACCESS_TOKEN_COOKIE] ?? null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([extraerDeCookie]),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_ACCESS_SECRET')!,
    });
  }

  // Se ejecuta en cada request autenticado. Verificamos que el usuario siga activo
  // (si un Administrador del Sistema desactiva a alguien, pierde acceso de inmediato).
  async validate(payload: JwtPayload) {
    const usuario = await this.prisma.usuarioSistema.findUnique({
      where: { id: payload.sub },
      include: { rol: true },
    });

    if (!usuario || !usuario.estado) {
      throw new UnauthorizedException('Usuario inactivo o inexistente');
    }

    return { id: usuario.id, email: usuario.email, rol: usuario.rol.nombre };
  }
}
