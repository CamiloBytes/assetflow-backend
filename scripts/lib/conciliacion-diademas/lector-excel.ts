/**
 * Lectura de los libros Excel históricos de diademas ("Formato asignacion y retorno", una hoja
 * ASIGNACION + una hoja RETORNO por libro, ver reporte de análisis de la conversación de diseño).
 *
 * Recorre TODOS los libros que se le pasen y TODAS sus hojas (punto 3 del requerimiento):
 * identifica cuáles son ASIGNACION/RETORNO por el nombre de la hoja (con alias, por si algún
 * libro futuro las nombra distinto) y registra el resto como ignoradas, sin detener el proceso
 * por una hoja irrelevante (confirmado con los 2 archivos reales: ActivosRetirados/DINAMICA/
 * BORRADOR/Hoja1/Hoja2/Aux/ACTA ASG/ACTA RT/Firma no son tabulares o no aportan a la
 * conciliación — ver reporte de análisis).
 *
 * Las columnas se resuelven por NOMBRE de encabezado (no por posición fija), con normalización
 * de tildes/mayúsculas y fallbacks documentados para los encabezados corruptos confirmados en el
 * archivo de la sede 77-1 (columna PLACA de ASIGNACION, y DIA/MES/AÑO2 de RETORNO).
 */
import * as XLSX from 'xlsx';
import { EstadoLaboral, TipoAsignacion } from '@prisma/client';
import {
  construirFecha,
  limpiar,
  limpiarONull,
  normalizarCedula,
  normalizarPlaca,
  parseFechaTexto,
  parsePrecio,
} from './normalizadores';
import { FilaAsignacion, FilaOmitida, FilaRetorno } from './tipos';
import { validarArchivoXlsx } from '../../../src/common/utils/validar-xlsx.util';

const ALIAS_HOJA_ASIGNACION = ['ASIGNACION', 'ASIGNACIONES', 'ENTREGA', 'ENTREGAS'];
const ALIAS_HOJA_RETORNO = ['RETORNO', 'RETORNOS', 'DEVOLUCION', 'DEVOLUCIONES'];

// Filas con este valor en TIPO DE DIADEMA no son diademas (encontrado en datos reales: 17 filas
// de "ENTREGA DE YUBIKEY" mezcladas en la hoja ASIGNACION de la sede 77-1) — se excluyen, no se
// inventan como si fueran una diadema más.
const TIPOS_NO_DIADEMA = ['YUBIKEY'];

export interface ResumenHoja {
  archivo: string;
  hoja: string;
  tipo: 'ASIGNACION' | 'RETORNO' | 'IGNORADA';
  filasLeidas: number;
  motivo?: string; // solo para IGNORADA
}

export interface ResultadoLectura {
  asignaciones: FilaAsignacion[];
  retornos: FilaRetorno[];
  omitidas: FilaOmitida[];
  hojas: ResumenHoja[];
}

function normalizarTextoHeader(valor: unknown): string {
  return (valor ?? '')
    .toString()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // quita tildes
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function buscarColumna(header: unknown[], alias: string[]): number {
  const normalizados = header.map(normalizarTextoHeader);
  for (const nombre of alias) {
    const idx = normalizados.indexOf(normalizarTextoHeader(nombre));
    if (idx !== -1) return idx;
  }
  return -1;
}

function tipoDeHoja(nombreHoja: string): 'ASIGNACION' | 'RETORNO' | null {
  const normalizado = normalizarTextoHeader(nombreHoja);
  if (ALIAS_HOJA_ASIGNACION.some((a) => normalizarTextoHeader(a) === normalizado)) return 'ASIGNACION';
  if (ALIAS_HOJA_RETORNO.some((a) => normalizarTextoHeader(a) === normalizado)) return 'RETORNO';
  return null;
}

interface ColumnasAsignacion {
  dia: number;
  mes: number;
  anio: number;
  fechaTexto: number;
  sede: number;
  procedimiento: number;
  tipoDiadema: number;
  documento: number;
  campana: number;
  cargo: number;
  nombre: number;
  marca: number;
  serial: number;
  placa: number;
  precio: number;
  tipoAsignacion: number;
  observacion: number;
  tecnicoDocumento: number;
  tecnicoNombre: number;
  tecnicoCargo: number;
  estatusAgente: number;
}

interface ColumnasRetorno {
  dia: number;
  mes: number;
  anio: number;
  fechaTexto: number;
  sede: number;
  procedimiento: number;
  documento: number;
  campana: number;
  cargo: number;
  nombre: number;
  marca: number;
  serial: number;
  placa: number;
  estadoDiadema: number;
  observacion: number;
  tecnicoDocumento: number;
  tecnicoNombre: number;
  tecnicoCargo: number;
}

function resolverColumnasAsignacion(header: unknown[], archivo: string): ColumnasAsignacion {
  const requerida = (alias: string[], etiqueta: string): number => {
    const idx = buscarColumna(header, alias);
    if (idx === -1) throw new Error(`${archivo} / ASIGNACION: no se encontró la columna "${etiqueta}" (alias probados: ${alias.join(', ')})`);
    return idx;
  };

  const serial = requerida(['SERIAL DIADEMA'], 'SERIAL DIADEMA');
  let placa = buscarColumna(header, ['PLACA DIADEMA']);
  if (placa === -1) {
    // Encabezado corrupto confirmado en la sede 77-1 (dato en vez de título); en ambos formatos
    // conocidos la placa va inmediatamente después del serial.
    placa = serial + 1;
  }

  return {
    dia: requerida(['DIA'], 'DIA'),
    mes: requerida(['MES'], 'MES'),
    anio: requerida(['ANO2'], 'AÑO2'),
    sede: requerida(['SEDE'], 'SEDE'),
    procedimiento: requerida(['PROCEDIMIENTO'], 'PROCEDIMIENTO'),
    tipoDiadema: requerida(['TIPO DE DIADEMA'], 'TIPO DE DIADEMA'),
    documento: requerida(['N DOCUMENTO'], 'N°DOCUMENTO'),
    campana: requerida(['CAMPANA'], 'CAMPAÑA'),
    cargo: requerida(['CARGO'], 'CARGO'),
    nombre: requerida(['NOMBRE COMPLETO'], 'NOMBRE COMPLETO'),
    marca: requerida(['MARCA DIADEMA'], 'MARCA DIADEMA'),
    serial,
    placa,
    fechaTexto: buscarColumna(header, ['FECHA']),
    precio: buscarColumna(header, ['PRECIO', 'VALOR DIADEMA']),
    tipoAsignacion: buscarColumna(header, ['TIPO DE ASIGNACION']),
    observacion: buscarColumna(header, ['OBSERVACION']),
    tecnicoDocumento: buscarColumna(header, ['N DOC TECNICO QUE ASIGNADA']),
    tecnicoNombre: buscarColumna(header, ['NOMBRE TECNICO']),
    tecnicoCargo: buscarColumna(header, ['CARGO TECNICO']),
    estatusAgente: buscarColumna(header, ['ESTATUS AGENTE']),
  };
}

function resolverColumnasRetorno(header: unknown[], archivo: string): ColumnasRetorno {
  const requerida = (alias: string[], etiqueta: string): number => {
    const idx = buscarColumna(header, alias);
    if (idx === -1) throw new Error(`${archivo} / RETORNO: no se encontró la columna "${etiqueta}" (alias probados: ${alias.join(', ')})`);
    return idx;
  };

  const sede = requerida(['SEDE'], 'SEDE');
  let dia = buscarColumna(header, ['DIA']);
  let mes = buscarColumna(header, ['MES']);
  let anio = buscarColumna(header, ['ANO2']);
  if (dia === -1 || mes === -1 || anio === -1) {
    // Encabezado corrupto confirmado en la sede 77-1: van inmediatamente antes de SEDE.
    dia = sede - 3;
    mes = sede - 2;
    anio = sede - 1;
  }

  return {
    dia,
    mes,
    anio,
    fechaTexto: buscarColumna(header, ['FECHA']),
    sede,
    procedimiento: requerida(['PROCEDIMIENTO'], 'PROCEDIMIENTO'),
    documento: requerida(['N DOCUMENTO'], 'N°DOCUMENTO'),
    campana: buscarColumna(header, ['CAMPANA']),
    cargo: buscarColumna(header, ['CARGO']),
    nombre: requerida(['NOMBRE COMPLETO'], 'NOMBRE COMPLETO'),
    marca: buscarColumna(header, ['MARCA DIADEMA']),
    serial: buscarColumna(header, ['SERIAL DIADEMA']),
    placa: requerida(['PLACA DIADEMA'], 'PLACA DIADEMA'),
    estadoDiadema: buscarColumna(header, ['ESTADO DIADEMA']),
    observacion: buscarColumna(header, ['OBSERVACION']),
    tecnicoDocumento: buscarColumna(header, ['N DOC TECNICO QUE RECIBE']),
    tecnicoNombre: buscarColumna(header, ['NOMBRE TECNICO']),
    tecnicoCargo: buscarColumna(header, ['CARGO TECNICO']),
  };
}

function valorEn(fila: unknown[], indice: number): unknown {
  return indice === -1 ? undefined : fila[indice];
}

const PATRON_NOTACION_CIENTIFICA = /^-?\d+(\.\d+)?E[+-]\d+$/i;

/**
 * Cuando una placa se digitó como número puro y sin ceros a la izquierda de más de ~11 dígitos
 * (confirmado en datos reales: pasa con la nomenclatura Jabra "15281001XXXX"), Excel la formatea
 * en notación científica ("1.5281E+11"), perdiendo los últimos dígitos si se lee con `raw:false`.
 * El valor numérico exacto sigue existiendo en la celda (`raw:true`); se usa ese en vez del
 * formateado cuando se detecta el patrón, en vez de guardar una placa con dígitos perdidos.
 */
function valorPlacaEn(filaFormateada: unknown[], filaCruda: unknown[], indice: number): unknown {
  const formateado = valorEn(filaFormateada, indice);
  if (typeof formateado === 'string' && PATRON_NOTACION_CIENTIFICA.test(formateado.trim())) {
    const crudo = valorEn(filaCruda, indice);
    if (typeof crudo === 'number' && Number.isSafeInteger(crudo)) {
      return String(crudo);
    }
  }
  return formateado;
}

function parseTipoAsignacion(valor: unknown): TipoAsignacion {
  return limpiar(valor).toUpperCase().includes('TEMPORAL') ? TipoAsignacion.TEMPORAL : TipoAsignacion.PERMANENTE;
}

function parseEstatusAgente(valor: unknown): EstadoLaboral {
  return limpiar(valor).toUpperCase() === 'RETIRADO' ? EstadoLaboral.INACTIVO : EstadoLaboral.ACTIVO;
}

function esFilaVacia(valores: unknown[]): boolean {
  return valores.every((v) => !limpiar(v));
}

function leerHojaAsignacion(
  ws: XLSX.WorkSheet,
  archivo: string,
  hoja: string,
  omitidas: FilaOmitida[],
): FilaAsignacion[] {
  const filas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
  const filasCrudas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' });
  const cols = resolverColumnasAsignacion(filas[0] ?? [], archivo);
  const resultado: FilaAsignacion[] = [];
  let vaciasSeguidas = 0;

  for (let i = 1; i < filas.length; i++) {
    const fila = filas[i];
    const filaExcel = i + 1;
    if (esFilaVacia(fila)) {
      vaciasSeguidas++;
      // El !ref de estas hojas suele estar inflado por formato aplicado a toda la columna (visto
      // en los 2 archivos reales: rangos de +1M filas con datos reales solo en las primeras
      // ~2500); cortar tras una cola larga de filas vacías evita iterar el resto sin sentido.
      if (resultado.length > 0 && vaciasSeguidas > 200) break;
      continue;
    }
    vaciasSeguidas = 0;

    const tipoDiadema = limpiar(valorEn(fila, cols.tipoDiadema));
    if (TIPOS_NO_DIADEMA.some((t) => tipoDiadema.toUpperCase().includes(t))) {
      omitidas.push({ tipo: 'ASIGNACION', motivo: 'NO_ES_DIADEMA', archivoOrigen: archivo, hojaOrigen: hoja, filaExcel, detalle: `TIPO DE DIADEMA="${tipoDiadema}"` });
      continue;
    }

    const cedulaOriginal = limpiar(valorEn(fila, cols.documento));
    const placaOriginal = limpiar(valorPlacaEn(fila, filasCrudas[i] ?? [], cols.placa));
    const nombre = limpiar(valorEn(fila, cols.nombre));
    // DIA/MES/AÑO2 vienen vacíos en varias filas reales; la columna FECHA (texto "M/D/YY") suele
    // seguir presente en esos casos y sirve de respaldo antes de descartar la fila.
    const fecha =
      construirFecha(valorEn(fila, cols.dia), valorEn(fila, cols.mes), valorEn(fila, cols.anio)) ??
      parseFechaTexto(valorEn(fila, cols.fechaTexto));

    if (!cedulaOriginal) {
      omitidas.push({ tipo: 'ASIGNACION', motivo: 'SIN_CEDULA', archivoOrigen: archivo, hojaOrigen: hoja, filaExcel, detalle: 'N°DOCUMENTO vacío' });
      continue;
    }
    if (!fecha) {
      omitidas.push({ tipo: 'ASIGNACION', motivo: 'FECHA_INVALIDA', archivoOrigen: archivo, hojaOrigen: hoja, filaExcel, detalle: `DIA/MES/AÑO2 no forman una fecha válida (cédula ${cedulaOriginal})` });
      continue;
    }
    const placa = normalizarPlaca(placaOriginal, valorEn(fila, cols.marca) as string | undefined);
    if (!placa) {
      omitidas.push({ tipo: 'ASIGNACION', motivo: 'SIN_PLACA', archivoOrigen: archivo, hojaOrigen: hoja, filaExcel, detalle: `PLACA DIADEMA vacía o "N/A" (cédula ${cedulaOriginal})` });
      continue;
    }
    if (!nombre) {
      omitidas.push({ tipo: 'ASIGNACION', motivo: 'SIN_NOMBRE', archivoOrigen: archivo, hojaOrigen: hoja, filaExcel, detalle: `NOMBRE COMPLETO vacío (cédula ${cedulaOriginal})` });
      continue;
    }

    resultado.push({
      cedula: normalizarCedula(cedulaOriginal),
      cedulaOriginal,
      placa,
      placaOriginal,
      fecha,
      sede: limpiar(valorEn(fila, cols.sede)),
      procedimiento: limpiar(valorEn(fila, cols.procedimiento)),
      tipoDiadema,
      campana: limpiarONull(valorEn(fila, cols.campana)),
      cargo: limpiarONull(valorEn(fila, cols.cargo)),
      nombre,
      marca: limpiar(valorEn(fila, cols.marca)) || 'No especificada',
      serial: limpiarONull(valorEn(fila, cols.serial)),
      precio: parsePrecio(valorEn(fila, cols.precio)),
      tipoAsignacion: parseTipoAsignacion(valorEn(fila, cols.tipoAsignacion)),
      observacion: limpiarONull(valorEn(fila, cols.observacion)),
      tecnicoDocumento: limpiarONull(valorEn(fila, cols.tecnicoDocumento)),
      tecnicoNombre: limpiarONull(valorEn(fila, cols.tecnicoNombre)),
      tecnicoCargo: limpiarONull(valorEn(fila, cols.tecnicoCargo)),
      estatusAgente: parseEstatusAgente(valorEn(fila, cols.estatusAgente)),
      archivoOrigen: archivo,
      hojaOrigen: hoja,
      filaExcel,
    });
  }

  return resultado;
}

function leerHojaRetorno(ws: XLSX.WorkSheet, archivo: string, hoja: string, omitidas: FilaOmitida[]): FilaRetorno[] {
  const filas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
  const filasCrudas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' });
  const cols = resolverColumnasRetorno(filas[0] ?? [], archivo);
  const resultado: FilaRetorno[] = [];
  let vaciasSeguidas = 0;

  for (let i = 1; i < filas.length; i++) {
    const fila = filas[i];
    const filaExcel = i + 1;
    if (esFilaVacia(fila)) {
      vaciasSeguidas++;
      if (resultado.length > 0 && vaciasSeguidas > 200) break;
      continue;
    }
    vaciasSeguidas = 0;

    const cedulaOriginal = limpiar(valorEn(fila, cols.documento));
    const placaOriginal = limpiar(valorPlacaEn(fila, filasCrudas[i] ?? [], cols.placa));
    const fecha =
      construirFecha(valorEn(fila, cols.dia), valorEn(fila, cols.mes), valorEn(fila, cols.anio)) ??
      parseFechaTexto(valorEn(fila, cols.fechaTexto));

    if (!cedulaOriginal) {
      omitidas.push({ tipo: 'RETORNO', motivo: 'SIN_CEDULA', archivoOrigen: archivo, hojaOrigen: hoja, filaExcel, detalle: 'N°DOCUMENTO vacío' });
      continue;
    }
    if (!fecha) {
      omitidas.push({ tipo: 'RETORNO', motivo: 'FECHA_INVALIDA', archivoOrigen: archivo, hojaOrigen: hoja, filaExcel, detalle: `DIA/MES/AÑO2 no forman una fecha válida (cédula ${cedulaOriginal})` });
      continue;
    }

    // Sin placa SÍ se conserva (a diferencia de ASIGNACION): es justamente el caso "devolución
    // sin placa identificable" que el motor debe clasificar como SIN_PLACA_NO_IDENTIFICADA, no
    // un dato incompleto que se descarta (puntos 6/15/16 del requerimiento).
    const placa = normalizarPlaca(placaOriginal, valorEn(fila, cols.marca) as string | undefined);

    resultado.push({
      cedula: normalizarCedula(cedulaOriginal),
      cedulaOriginal,
      placa,
      placaOriginal,
      fecha,
      sede: limpiar(valorEn(fila, cols.sede)),
      procedimiento: limpiar(valorEn(fila, cols.procedimiento)),
      nombre: limpiar(valorEn(fila, cols.nombre)),
      estadoDiademaTexto: limpiarONull(valorEn(fila, cols.estadoDiadema)),
      observacion: limpiarONull(valorEn(fila, cols.observacion)),
      tecnicoDocumento: limpiarONull(valorEn(fila, cols.tecnicoDocumento)),
      tecnicoNombre: limpiarONull(valorEn(fila, cols.tecnicoNombre)),
      tecnicoCargo: limpiarONull(valorEn(fila, cols.tecnicoCargo)),
      archivoOrigen: archivo,
      hojaOrigen: hoja,
      filaExcel,
    });
  }

  return resultado;
}

/**
 * Procesa un libro ya cargado (por ruta o por buffer) acumulando en los resultados. Misma lógica
 * para las dos puertas de entrada: el script (leerLibros, desde disco) y el endpoint multipart
 * (leerLibrosDesdeBuffers, desde el archivo subido en memoria).
 */
function acumularLibro(
  wb: XLSX.WorkBook,
  nombreArchivo: string,
  acumulador: { asignaciones: FilaAsignacion[]; retornos: FilaRetorno[]; omitidas: FilaOmitida[]; hojas: ResumenHoja[] },
): void {
  const { asignaciones, retornos, omitidas, hojas } = acumulador;
  for (const nombreHoja of wb.SheetNames) {
    const tipo = tipoDeHoja(nombreHoja);
    if (!tipo) {
      hojas.push({ archivo: nombreArchivo, hoja: nombreHoja, tipo: 'IGNORADA', filasLeidas: 0, motivo: 'Nombre de hoja no reconocido como ASIGNACION/RETORNO' });
      continue;
    }

    const ws = wb.Sheets[nombreHoja];
    if (tipo === 'ASIGNACION') {
      const filas = leerHojaAsignacion(ws, nombreArchivo, nombreHoja, omitidas);
      asignaciones.push(...filas);
      hojas.push({ archivo: nombreArchivo, hoja: nombreHoja, tipo, filasLeidas: filas.length });
    } else {
      const filas = leerHojaRetorno(ws, nombreArchivo, nombreHoja, omitidas);
      retornos.push(...filas);
      hojas.push({ archivo: nombreArchivo, hoja: nombreHoja, tipo, filasLeidas: filas.length });
    }
  }
}

export function leerLibros(rutas: string[]): ResultadoLectura {
  const acumulador = { asignaciones: [] as FilaAsignacion[], retornos: [] as FilaRetorno[], omitidas: [] as FilaOmitida[], hojas: [] as ResumenHoja[] };

  for (const ruta of rutas) {
    const nombreArchivo = ruta.split('/').pop() ?? ruta;
    const wb = XLSX.readFile(ruta, { cellDates: false });
    acumularLibro(wb, nombreArchivo, acumulador);
  }

  return acumulador;
}

/** Igual que leerLibros, pero para archivos ya en memoria (endpoint multipart). */
export function leerLibrosDesdeBuffers(
  archivos: { nombre: string; buffer: Buffer }[],
): ResultadoLectura {
  const acumulador = { asignaciones: [] as FilaAsignacion[], retornos: [] as FilaRetorno[], omitidas: [] as FilaOmitida[], hojas: [] as ResumenHoja[] };

  for (const { nombre, buffer } of archivos) {
    validarArchivoXlsx(buffer);
    const wb = XLSX.read(buffer, { cellDates: false, type: 'buffer' });
    acumularLibro(wb, nombre, acumulador);
  }

  return acumulador;
}
