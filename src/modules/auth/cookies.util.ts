import type { CookieOptions, Response } from 'express';

export const ACCESS_TOKEN_COOKIE = 'aqi_access_token';
export const REFRESH_TOKEN_COOKIE = 'aqi_refresh_token';

/** Convierte "15m" / "7d" / "30s" / "3600" (segundos) al equivalente en milisegundos. */
export function duracionAMs(duracion: string): number {
  const match = /^(\d+)(ms|s|m|h|d)?$/.exec(duracion.trim());
  if (!match) throw new Error(`Duración inválida: "${duracion}"`);

  const valor = Number(match[1]);
  const unidad = match[2] ?? 's';
  const factores: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  return valor * factores[unidad];
}

/**
 * Opciones comunes de las cookies de sesión. `secure` solo se activa en producción porque los
 * navegadores descartan cookies `Secure` fuera de HTTPS (rompería el login en `http://localhost`
 * en desarrollo). `sameSite: 'lax'` es el valor recomendado para cookies de sesión: bloquea el
 * envío en requests cross-site que cambian estado (protección CSRF) pero sigue permitiendo que
 * la cookie viaje en una navegación normal (abrir un link, refrescar la página).
 */
function cookieOptionsBase(esProduccion: boolean): Omit<CookieOptions, 'maxAge' | 'path'> {
  return {
    httpOnly: true,
    secure: esProduccion,
    sameSite: 'lax',
  };
}

export function setearCookiesSesion(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
  duraciones: { accessExpiresIn: string; refreshExpiresIn: string },
  esProduccion: boolean,
): void {
  const base = cookieOptionsBase(esProduccion);

  // La cookie vive lo que el refresh (ventana de inactividad), no lo que el JWT: así el navegador
  // sigue mandándola con el access ya vencido y el frontend lo renueva con `/auth/refresh`. Cada
  // refresh vuelve a fijar ambas cookies, por eso la ventana es deslizante: se cierra solo tras
  // `refreshExpiresIn` sin ninguna renovación.
  res.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    ...base,
    path: '/',
    maxAge: duracionAMs(duraciones.refreshExpiresIn),
  });

  // Alcance reducido a propósito: el refreshToken solo se necesita en /auth/*, así que el
  // navegador nunca lo envía en el resto de las requests a la API.
  res.cookie(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    ...base,
    path: '/api/v1/auth',
    maxAge: duracionAMs(duraciones.refreshExpiresIn),
  });
}

export function limpiarCookiesSesion(res: Response, esProduccion: boolean): void {
  const base = cookieOptionsBase(esProduccion);
  res.clearCookie(ACCESS_TOKEN_COOKIE, { ...base, path: '/' });
  res.clearCookie(REFRESH_TOKEN_COOKIE, { ...base, path: '/api/v1/auth' });
}
