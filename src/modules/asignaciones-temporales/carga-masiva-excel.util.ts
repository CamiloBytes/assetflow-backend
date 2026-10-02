import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { MAX_FILAS_CARGA_MASIVA } from './dto/carga-masiva.dto';

export interface FilaExcel {
  /** Número de fila tal como se ve en Excel (la 1 es el encabezado). */
  fila: number;
  documento: string;
  nombre: string;
  placa: string;
  /** Contenido de la columna "Firma asesor" (opcional): data URL PNG/JPEG si ya viene firmada. */
  firma?: string;
}

const HOJA_DATOS = 'Datos';

function normalizarEncabezado(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** "1.001.234.567" / " 1001234567 " -> "1001234567". Si trae letras no se altera (solo trim). */
export function normalizarDocumento(valor: unknown): string {
  const texto = String(valor ?? '').trim();
  return /^[\d.,\s]+$/.test(texto) ? texto.replace(/[.,\s]/g, '') : texto;
}

/** Lee el Excel de la carga (hoja "Datos" o la primera) y devuelve las filas con datos. No valida contenido. */
export function leerFilasCargaMasiva(buffer: Buffer): FilaExcel[] {
  let libro: XLSX.WorkBook;
  try {
    libro = XLSX.read(buffer, { type: 'buffer' });
  } catch {
    throw new BadRequestException('No se pudo leer el archivo: no es un Excel (.xlsx) válido.');
  }
  const hoja = libro.Sheets[HOJA_DATOS] ?? libro.Sheets[libro.SheetNames[0]];
  if (!hoja) throw new BadRequestException('El Excel no tiene hojas.');

  const matriz = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: false, defval: '' });
  if (matriz.length === 0) throw new BadRequestException('El Excel está vacío.');

  const encabezados = matriz[0].map(normalizarEncabezado);
  const idxDocumento = encabezados.indexOf('documento');
  const idxNombre = encabezados.indexOf('nombre');
  const idxPlaca = encabezados.findIndex((h) => h === 'placaactivo' || h === 'placa');
  const idxFirma = encabezados.findIndex((h) => h === 'firmaasesor' || h === 'firma');
  const faltantes = [
    idxDocumento < 0 ? 'Documento' : null,
    idxNombre < 0 ? 'Nombre' : null,
    idxPlaca < 0 ? 'Placa activo' : null,
  ].filter(Boolean);
  if (faltantes.length) {
    throw new BadRequestException(`Faltan columnas en el Excel: ${faltantes.join(', ')}. Descarga la plantilla para ver el formato.`);
  }

  const filas: FilaExcel[] = [];
  matriz.slice(1).forEach((celdas, i) => {
    const documento = normalizarDocumento(celdas[idxDocumento]);
    const nombre = String(celdas[idxNombre] ?? '').trim();
    const placa = String(celdas[idxPlaca] ?? '').trim();
    const firma = idxFirma >= 0 ? String(celdas[idxFirma] ?? '').trim() : '';
    if (!documento && !nombre && !placa && !firma) return; // fila totalmente vacía
    filas.push({ fila: i + 2, documento, nombre, placa, ...(firma ? { firma } : {}) });
  });

  if (filas.length === 0) throw new BadRequestException('El Excel no tiene filas de datos.');
  if (filas.length > MAX_FILAS_CARGA_MASIVA) {
    throw new BadRequestException(`El Excel tiene ${filas.length} filas; el máximo por carga es ${MAX_FILAS_CARGA_MASIVA}.`);
  }
  return filas;
}

export function generarPlantillaCargaMasiva(): Buffer {
  const libro = XLSX.utils.book_new();
  const datos = XLSX.utils.aoa_to_sheet([['Documento', 'Nombre', 'Placa activo', 'Firma asesor']]);
  datos['!cols'] = [{ wch: 18 }, { wch: 36 }, { wch: 22 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(libro, datos, HOJA_DATOS);

  const instrucciones = XLSX.utils.aoa_to_sheet([
    ['Instrucciones'],
    ['1. Llena la hoja "Datos" desde la fila 2: una fila por persona.'],
    ['2. Documento, Nombre y Placa activo son obligatorios.'],
    ['3. Cada placa debe ser una diadema disponible y no puede repetirse. Cada persona recibe una sola diadema.'],
    ['4. Firma asesor es opcional: puede traer la firma como imagen en base64 (data:image/png;base64,...). Si queda vacía, el asesor firma en pantalla antes de confirmar.'],
    ['5. Campaña y datos del formador se ingresan en el sistema, no en este archivo.'],
    ['Ejemplo: 1001234567 | Juan Pérez | 15281001-1639'],
  ]);
  instrucciones['!cols'] = [{ wch: 100 }];
  XLSX.utils.book_append_sheet(libro, instrucciones, 'Instrucciones');
  return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function generarExcelErrores(filas: Array<{ fila: number; documento: string; nombre: string; placa: string; firma?: string; errores: string[] }>): Buffer {
  const libro = XLSX.utils.book_new();
  const hoja = XLSX.utils.aoa_to_sheet([
    ['Fila', 'Documento', 'Nombre', 'Placa activo', 'Firma asesor', 'Motivo del error'],
    ...filas.map((f) => [f.fila, f.documento, f.nombre, f.placa, f.firma ? 'Sí' : 'No', f.errores.join('; ')]),
  ]);
  hoja['!cols'] = [{ wch: 6 }, { wch: 18 }, { wch: 36 }, { wch: 22 }, { wch: 14 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(libro, hoja, 'Rechazados');
  return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
