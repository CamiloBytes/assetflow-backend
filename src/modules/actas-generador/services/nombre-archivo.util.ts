import { randomUUID } from 'crypto';

/**
 * Nombres de archivo:
 *   acta:  {DOCUMENTO}-{CONSECUTIVO}[-V{n}].pdf   (la subcarpeta por operación evita choques; ver StorageService.guardarActa)
 *   firma: FIRMA-{ENTREGA|RECIBE}-{CONSECUTIVO}-{YYYYMMDD}[-V{n}]-{UUID8}.{ext}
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
  documento: string;
  consecutivo: string;
  version: number;
  extension?: string;
}): string {
  const { documento, consecutivo, version, extension = 'pdf' } = params;
  const doc = sanitizarSegmento(documento);
  if (!doc) throw new Error('No hay documento del colaborador para nombrar el acta.');
  return `${doc}-${sanitizarSegmento(consecutivo)}${sufijoVersion(version)}.${extension}`;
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
