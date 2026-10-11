import { randomUUID } from 'crypto';

/**
 * Convención de nombres de archivo (única para todo el módulo):
 *
 *   {DOCUMENTO}-{CONSECUTIVO}[-V{n}].pdf          ej. 1043136986-77-1-170926-711.pdf
 *   FIRMA-{ENTREGA|RECIBE}-{CONSECUTIVO}-{YYYYMMDD}[-V{n}]-{UUID8}.{ext}
 *
 * Reglas:
 * - DOCUMENTO es la identificación del colaborador dueño del acta (sale de la BD, no del cliente).
 * - El consecutivo (SEDE-DDMMAA-ID) es la llave de negocio del acta. La asignación y la
 *   devolución de un mismo registro comparten consecutivo, así que el nombre NO las distingue:
 *   lo hace la subcarpeta por operación (ver StorageService.guardarActa).
 * - Si se regenera, la versión >1 se agrega como "-V{n}" para no pisar la anterior.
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
