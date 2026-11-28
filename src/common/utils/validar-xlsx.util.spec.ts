import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { limitesSubidaExcel, opcionesSubidaXlsx, validarArchivoXlsx } from './validar-xlsx.util';

function xlsxReal(): Buffer {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['a', 'b'], [1, 2]]), 'Datos');
  return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/** Posición de la primera entrada del directorio central (para falsear su tamaño declarado). */
function primeraEntradaDirectorio(zip: Buffer): number {
  return zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
}

describe('validarArchivoXlsx', () => {
  it('acepta un .xlsx real', () => {
    expect(() => validarArchivoXlsx(xlsxReal())).not.toThrow();
  });

  it('rechaza un archivo que no es zip aunque se llame .xlsx', () => {
    expect(() => validarArchivoXlsx(Buffer.from('<html>no soy un excel</html>'.repeat(10)))).toThrow(BadRequestException);
    expect(() => validarArchivoXlsx(Buffer.alloc(0))).toThrow(BadRequestException);
  });

  it('rechaza un .xls antiguo (OLE2)', () => {
    const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(100)]);
    expect(() => validarArchivoXlsx(ole)).toThrow(BadRequestException);
  });

  it('rechaza un zip cuyo contenido descomprimido declarado supera el límite (zip bomb)', () => {
    const zip = xlsxReal();
    zip.writeUInt32LE(0xffffffff, primeraEntradaDirectorio(zip) + 24);
    expect(() => validarArchivoXlsx(zip)).toThrow(/demasiado grande/);
  });

  it('respeta límites personalizados', () => {
    expect(() => validarArchivoXlsx(xlsxReal(), { maxBytesDescomprimidos: 10, maxEntradas: 200 })).toThrow(/demasiado grande/);
    expect(() => validarArchivoXlsx(xlsxReal(), { maxBytesDescomprimidos: 1e9, maxEntradas: 1 })).toThrow(/demasiados componentes/);
  });

  it('rechaza un zip con el directorio central truncado', () => {
    const zip = xlsxReal();
    expect(() => validarArchivoXlsx(zip.subarray(0, zip.length - 30))).toThrow(BadRequestException);
  });
});

describe('limitesSubidaExcel', () => {
  it('acota archivos, campos y partes además del tamaño', () => {
    expect(limitesSubidaExcel(1024)).toEqual({ fileSize: 1024, files: 1, fields: 20, parts: 25 });
  });
});

describe('filtro de subida de Excel', () => {
  const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  it.each([
    ['carga.xlsx', xlsx, false, true],
    ['carga.xlsx', 'application/octet-stream', false, false],
    ['historico.xlsm', 'application/octet-stream', false, false],
    ['historico.xlsm', 'application/octet-stream', true, true],
    ['carga.pdf', xlsx, true, false],
  ])('aplica la política a %s (%s), histórico %s', (originalname, mimetype, historico, esperado) => {
    const opciones = opcionesSubidaXlsx(1024, historico);
    const aceptar = jest.fn();
    opciones.fileFilter({}, { originalname, mimetype } as Express.Multer.File, aceptar);
    expect(aceptar).toHaveBeenCalledWith(esperado ? null : expect.any(Error), esperado);
    expect(opciones.limits.fileSize).toBe(1024);
  });
});
