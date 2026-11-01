import { createHash, timingSafeEqual } from 'crypto';

const PREFIJO = 'sha256:';

/**
 * Huella del refresh token que se guarda en BD. Es SHA-256 del token COMPLETO, no bcrypt: bcrypt solo
 * lee los primeros 72 bytes, y en un JWT esos bytes son el header y el inicio del payload (sub/email),
 * idénticos entre tokens del mismo usuario. Con bcrypt, un refresh token anterior (con firma válida y sin
 * vencer) seguía coincidiendo con el hash del nuevo, así que la rotación no invalidaba nada.
 */
export function huellaRefreshToken(token: string): string {
  return PREFIJO + createHash('sha256').update(token).digest('hex');
}

export function refreshTokenCoincide(token: string, huellaGuardada: string): boolean {
  const esperada = Buffer.from(huellaRefreshToken(token));
  const guardada = Buffer.from(huellaGuardada);
  return esperada.length === guardada.length && timingSafeEqual(esperada, guardada);
}
