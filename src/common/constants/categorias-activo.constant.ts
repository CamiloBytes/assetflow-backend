/**
 * Diademas es hoy la única categoría con datos reales (Etapa 1), pero ya tiene su propio
 * módulo dedicado (`/dispositivos`, lectura y escritura). El módulo genérico `/activos` queda
 * reservado para las categorías que se agreguen en Etapa 2 (PC, Pantallas, etc.) y por eso
 * excluye Diademas de sus listados/creación — ver `activos.service.ts`/`activos.controller.ts`.
 * Constante centralizada para no repetir el id "1" en cada módulo que necesita distinguirla.
 */
export const CATEGORIA_DIADEMA_ID = 1;

/**
 * Dispositivos que se gestionan desde `/dispositivos` (mismo ciclo de vida y misma acta).
 * Diademas conserva su id fijo; YubiKey se resuelve por nombre de categoría porque su id
 * lo asigna la base de datos (la migración 20261104120000 la crea).
 */
export enum TipoDispositivo {
  DIADEMA = 'DIADEMA',
  YUBIKEY = 'YUBIKEY',
}

export const NOMBRE_CATEGORIA_DIADEMA = 'Diademas';
export const NOMBRE_CATEGORIA_YUBIKEY = 'YubiKey';
export const NOMBRES_CATEGORIAS_DISPOSITIVO: string[] = [NOMBRE_CATEGORIA_DIADEMA, NOMBRE_CATEGORIA_YUBIKEY];

/** Placa física de una YubiKey: EC-Y + 5 dígitos (ej. EC-Y00001). */
export const PATRON_PLACA_YUBIKEY = /^EC-Y\d{5}$/;

export const CONFIG_DISPOSITIVO: Record<
  TipoDispositivo,
  { nombreCategoria: string; etiqueta: string; marcaPorDefecto?: string; patronPlaca?: RegExp }
> = {
  [TipoDispositivo.DIADEMA]: { nombreCategoria: NOMBRE_CATEGORIA_DIADEMA, etiqueta: 'DIADEMA' },
  [TipoDispositivo.YUBIKEY]: {
    nombreCategoria: NOMBRE_CATEGORIA_YUBIKEY,
    etiqueta: 'YUBIKEY',
    marcaPorDefecto: 'YUBICO',
    patronPlaca: PATRON_PLACA_YUBIKEY,
  },
};

/** Valida el formato de placa del dispositivo; las diademas no tienen formato obligatorio. */
export function validarPlacaDispositivo(tipo: TipoDispositivo, numeroActivo: string): string | null {
  const patron = CONFIG_DISPOSITIVO[tipo].patronPlaca;
  if (patron && !patron.test(numeroActivo.trim())) {
    return `La placa "${numeroActivo}" no tiene el formato de ${CONFIG_DISPOSITIVO[tipo].etiqueta} (EC-Y00000).`;
  }
  return null;
}
