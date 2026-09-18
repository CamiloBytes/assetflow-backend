/**
 * Normalización de marca para diademas, derivada de los valores REALES encontrados en la BD
 * (17 variantes distintas por typos/casing sobre solo ~9 marcas reales). Se usa tanto en la
 * migración one-off (scripts/migrar-tipos-activo.ts) como en la recarga histórica
 * (scripts/import-historico-diademas.ts), para que ambos caminos agrupen igual.
 *
 * "SIN_ESPECIFICAR": decisión explícita del usuario para los registros ambiguos (marca vacía o
 * evidentemente errónea, ej. numeroActivo/serial = "CAMARA").
 */
export const IDENTIFICADOR_SIN_ESPECIFICAR = 'SIN_ESPECIFICAR';

const MAPA_TYPOS: Record<string, string> = {
  LOGITECH: 'LOGITECH',
  PLANTRONICS: 'PLANTRONICS',
  PLATRONICS: 'PLANTRONICS', // typo real encontrado en BD
  XKIM: 'XKIM',
  XKIN: 'XKIM', // typo real encontrado en BD
  JABRA: 'JABRA',
  MAXELL: 'MAXELL',
  SENNHEISER: 'SENNHEISER',
  YEALINK: 'YEALINK',
  LENOVO: 'LENOVO',
};

export function normalizarMarcaDiadema(marcaCruda: string | null | undefined): string {
  const limpia = (marcaCruda ?? '').trim().toUpperCase();
  if (!limpia || limpia === 'NO ESPECIFICADA' || limpia === 'CAMARA') {
    return IDENTIFICADOR_SIN_ESPECIFICAR;
  }
  return MAPA_TYPOS[limpia] ?? limpia;
}
