import type { NextFunction, Request, Response } from 'express';

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** El IdP SAML devuelve al usuario con un POST cuyo Origin es el del IdP, no el del frontend. */
const RUTAS_EXENTAS = ['/auth/saml/callback'];

function normalizar(origen: string): string {
  return origen.trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Defensa en profundidad contra CSRF para las cookies de sesión. `SameSite=Lax` ya impide que un sitio
 * ajeno las envíe en un POST, pero no cubre a un subdominio hermano (mismo "site", otro origen). Los
 * navegadores mandan `Origin` en toda petición que cambia estado; si viene y no es uno de los orígenes
 * del frontend (`CORS_ORIGIN`) ni el propio host, se rechaza. Sin `Origin` (curl, scripts, el
 * backend de otro servicio) se deja pasar: no es un navegador, y sin cookie ajena no hay CSRF.
 */
export function crearVerificadorOrigen(origenesPermitidos: string[]) {
  const permitidos = new Set(origenesPermitidos.map(normalizar).filter(Boolean));

  return (req: Request, res: Response, next: NextFunction): void => {
    if (METODOS_SEGUROS.has(req.method)) return next();

    const origen = req.headers.origin;
    if (!origen) return next();
    if (RUTAS_EXENTAS.some((ruta) => req.path.endsWith(ruta))) return next();

    const normalizado = normalizar(origen);
    const mismoHost = req.headers.host !== undefined && /^https?:\/\/([^/]+)$/i.exec(normalizado)?.[1] === req.headers.host.toLowerCase();
    if (permitidos.has(normalizado) || mismoHost) return next();

    res.status(403).json({ statusCode: 403, message: 'Origen no permitido', error: 'Forbidden' });
  };
}
