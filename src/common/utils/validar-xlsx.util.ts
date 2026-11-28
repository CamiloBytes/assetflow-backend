import { BadRequestException } from '@nestjs/common';

/** Límites de multer para los endpoints que reciben un único Excel (el tamaño lo fija cada endpoint). */
export function limitesSubidaExcel(maxBytes: number) {
  return { fileSize: maxBytes, files: 1, fields: 20, parts: 25 };
}

export const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function opcionesSubidaXlsx(maxBytes: number, historico = false) {
  const extension = historico ? /\.(xlsx|xlsm)$/i : /\.xlsx$/i;
  const mensaje = historico ? 'El archivo debe ser un Excel (.xlsx o .xlsm).' : 'El archivo debe ser un Excel (.xlsx).';
  return {
    limits: limitesSubidaExcel(maxBytes),
    fileFilter: (_req: unknown, archivo: Express.Multer.File, callback: (error: Error | null, aceptar: boolean) => void) => {
      if (!extension.test(archivo.originalname) || (!historico && archivo.mimetype !== MIME_XLSX)) {
        return callback(new BadRequestException(mensaje), false);
      }
      callback(null, true);
    },
  };
}

const FIRMA_LOCAL_HEADER = 0x04034b50; // "PK\x03\x04"
const FIRMA_FIN_DIRECTORIO = 0x06054b50;
const FIRMA_ENTRADA_DIRECTORIO = 0x02014b50;
const TAMANO_FIN_DIRECTORIO = 22;
const MAX_COMENTARIO_ZIP = 0xffff;

export interface LimitesXlsx {
  /** Suma de los tamaños descomprimidos declarados por el zip. */
  maxBytesDescomprimidos: number;
  /** Número de entradas del zip (un .xlsx normal tiene decenas). */
  maxEntradas: number;
}

export const LIMITES_XLSX_DEFECTO: LimitesXlsx = { maxBytesDescomprimidos: 100 * 1024 * 1024, maxEntradas: 200 };

/**
 * Comprueba que el buffer sea de verdad un zip (.xlsx/.xlsm) y que su contenido descomprimido sea
 * razonable ANTES de pasárselo a SheetJS, que lo inflaría entero en memoria. El nombre y el
 * mimetype los manda el cliente, así que no prueban nada; los tamaños salen del directorio central
 * del zip (lo que un archivo mentiroso falsea, SheetJS lo rechaza al leerlo).
 */
export function validarArchivoXlsx(buffer: Buffer, limites: LimitesXlsx = LIMITES_XLSX_DEFECTO): void {
  const invalido = () => new BadRequestException('El archivo no es un Excel (.xlsx) válido.');

  if (buffer.length < TAMANO_FIN_DIRECTORIO || buffer.readUInt32LE(0) !== FIRMA_LOCAL_HEADER) throw invalido();

  const desde = Math.max(0, buffer.length - TAMANO_FIN_DIRECTORIO - MAX_COMENTARIO_ZIP);
  let fin = -1;
  for (let i = buffer.length - TAMANO_FIN_DIRECTORIO; i >= desde; i--) {
    if (buffer.readUInt32LE(i) === FIRMA_FIN_DIRECTORIO) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw invalido();

  const entradas = buffer.readUInt16LE(fin + 10);
  let posicion = buffer.readUInt32LE(fin + 16);
  if (entradas > limites.maxEntradas) {
    throw new BadRequestException('El Excel tiene demasiados componentes internos; no se procesa.');
  }

  let descomprimido = 0;
  for (let i = 0; i < entradas; i++) {
    if (posicion + 46 > buffer.length || buffer.readUInt32LE(posicion) !== FIRMA_ENTRADA_DIRECTORIO) throw invalido();
    descomprimido += buffer.readUInt32LE(posicion + 24);
    if (descomprimido > limites.maxBytesDescomprimidos) {
      throw new BadRequestException('El Excel descomprimido es demasiado grande; no se procesa.');
    }
    posicion += 46 + buffer.readUInt16LE(posicion + 28) + buffer.readUInt16LE(posicion + 30) + buffer.readUInt16LE(posicion + 32);
  }
}
