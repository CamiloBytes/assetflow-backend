import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Se ejecuta antes del guard JWT, incluso en rutas @Public como login y refresh.
 * req.secure usa TLS nativo o el protocolo fijado por un proxy de confianza en Express.
 * El HTTP interno sin proxy se admite únicamente para la sonda de salud local.
 */
@Injectable()
export class HttpsGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const produccion = this.config.get<string>('NODE_ENV') === 'production';
    const exigido = produccion || this.config.get<string>('REQUIRE_HTTPS') === 'true';
    if (context.getType() !== 'http' || !exigido) return true;
    const req = context.switchToHttp().getRequest<Request>();

    // Un formulario/página HTTP sigue siendo interceptable aunque envíe a una API HTTPS.
    if (req.headers.origin) {
      let origenSeguro = false;
      try {
        const origen = new URL(req.headers.origin);
        origenSeguro = origen.protocol === 'https:' && !origen.username && !origen.password && origen.pathname === '/' && !origen.search && !origen.hash;
      } catch { /* Origin inválido o "null": rechazar. */ }
      if (!origenSeguro) throw new ForbiddenException('El origen de la petición debe usar HTTPS.');
    }
    if (req.secure) return true;

    const reenviada = Object.keys(req.headers).some(h => h.toLowerCase().startsWith('x-forwarded-') || h.toLowerCase() === 'forwarded');
    const healthLocal = ['GET', 'HEAD'].includes(req.method) && req.path === '/api/v1/health'
      && !req.headers.origin && !reenviada && LOOPBACK.has(req.socket?.remoteAddress ?? '');
    if (healthLocal) return true;
    throw new ForbiddenException('Se requiere una conexión cifrada (HTTPS).');
  }
}
