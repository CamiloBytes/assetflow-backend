import { randomUUID } from 'crypto';
import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';

/**
 * Convención de nombres de archivo (única para todo el módulo):
 *
 *   ACTA-{OPERACION}-{TIPOACTIVO}-{CONSECUTIVO}-{YYYYMMDD}[-V{n}]-{UUID8}.pdf
 *   FIRMA-{ENTREGA|RECIBE}-{CONSECUTIVO}-{YYYYMMDD}[-V{n}]-{UUID8}.{ext}
 *
 * Reglas:
 * - NO se usa el nombre del empleado (dato personal y no único).
 * - El sufijo UUID evita colisiones aunque se regenere el mismo consecutivo el mismo día.
 * - El consecutivo (SEDE-DDMMAA-ID) se conserva porque es la llave de negocio del acta.
 */

function fechaCompacta(fecha: Date): string {
  const y = fecha.getUTCFullYear();
  const m = `${fecha.getUTCMonth() + 1}`.padStart(2, '0');
  const d = `${fecha.getUTCDate()}`.padStart(2, '0');
  return `${y}${m}${d}`;
}

function sufijoVersion(version: number): string {
  return version > 1 ? `-V${version}` : '';
}

function uuidCorto(): string {
  return randomUUID().replace(/-/g, '').slice(0, 8);
}

/** Limpia cualquier carácter que no sea seguro en un nombre de archivo, en cualquier SO. */
export function sanitizarSegmento(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toUpperCase();
}

export function construirNombreActa(params: {
  tipoActivo: TipoActivoActa;
  tipoOperacion: TipoOperacionActa;
  consecutivo: string;
  fecha: Date;
  version: number;
  extension?: string;
}): string {
  const { tipoActivo, tipoOperacion, consecutivo, fecha, version, extension = 'pdf' } = params;
  const partes = [
    'ACTA',
    sanitizarSegmento(tipoOperacion),
    sanitizarSegmento(tipoActivo),
    sanitizarSegmento(consecutivo),
    fechaCompacta(fecha),
  ];
  return `${partes.join('-')}${sufijoVersion(version)}-${uuidCorto()}.${extension}`;
}

export function construirNombreFirma(params: {
  quien: 'ENTREGA' | 'RECIBE';
  consecutivo: string;
  fecha: Date;
  version: number;
  extension: string;
}): string {
  const { quien, consecutivo, fecha, version, extension } = params;
  const partes = ['FIRMA', quien, sanitizarSegmento(consecutivo), fechaCompacta(fecha)];
  return `${partes.join('-')}${sufijoVersion(version)}-${uuidCorto()}.${extension}`;
}
