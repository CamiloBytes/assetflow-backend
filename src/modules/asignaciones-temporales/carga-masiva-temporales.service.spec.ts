import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { CargaMasivaTemporalesService } from './carga-masiva-temporales.service';
import { leerFilasCargaMasiva, normalizarDocumento } from './carga-masiva-excel.util';

function xlsx(filas: unknown[][], encabezado: string[] = ['Documento', 'Nombre', 'Placa activo']): Buffer {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([encabezado, ...filas]), 'Datos');
  return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('leerFilasCargaMasiva', () => {
  it('lee filas, ignora vacías y numera como en Excel', () => {
    const filas = leerFilasCargaMasiva(xlsx([[1001, 'Ana', 'P-1'], ['', '', ''], ['1.002', 'Luis', ' P-2 ']]));
    expect(filas).toEqual([
      { fila: 2, documento: '1001', nombre: 'Ana', placa: 'P-1' },
      { fila: 4, documento: '1002', nombre: 'Luis', placa: 'P-2' },
    ]);
  });

  it('lee la columna opcional "Firma asesor"', () => {
    const firma = 'data:image/png;base64,AAAA';
    const filas = leerFilasCargaMasiva(xlsx([[1, 'Ana', 'P-1', firma], [2, 'Luis', 'P-2', '']], ['Documento', 'Nombre', 'Placa activo', 'Firma asesor']));
    expect(filas[0].firma).toBe(firma);
    expect(filas[1].firma).toBeUndefined();
  });

  it('rechaza un Excel sin las columnas esperadas', () => {
    expect(() => leerFilasCargaMasiva(xlsx([[1, 2]], ['A', 'B']))).toThrow(BadRequestException);
  });

  it('normaliza documentos con puntos y espacios', () => {
    expect(normalizarDocumento(' 1.001.234.567 ')).toBe('1001234567');
    expect(normalizarDocumento('AB-12')).toBe('AB-12');
  });
});

describe('CargaMasivaTemporalesService.evaluarFilas', () => {
  const activo = (id: number, placa: string, estado: string, categoria = 1, asignadas = 0) => ({
    id,
    numeroActivo: placa,
    idCategoriaActivo: categoria,
    estado: { nombreEstado: estado },
    asignaciones: Array.from({ length: asignadas }, () => ({ id: 1 })),
  });

  const servicio = (activos: unknown[], empleados: unknown[] = []) => {
    const db = { activo: { findMany: jest.fn().mockResolvedValue(activos) }, empleado: { findMany: jest.fn().mockResolvedValue(empleados) } };
    return { db, service: new CargaMasivaTemporalesService({} as never, {} as never, {} as never) };
  };

  it('marca cada causa de error y consulta una sola vez por tabla', async () => {
    const { db, service } = servicio(
      [activo(1, 'OK', 'DISPONIBLE'), activo(2, 'ASIG', 'ASIGNADO'), activo(3, 'REV', 'EN_REVISION'), activo(4, 'PC', 'DISPONIBLE', 2)],
      [{ identificacion: '5', estadoLaboral: 'ACTIVO', esTemporal: false, asignaciones: [{ id: 9 }] }],
    );
    const filas = await service.evaluarFilas(db as never, [
      { fila: 2, documento: '1', nombre: 'A', placa: 'OK' },
      { fila: 3, documento: '2', nombre: 'B', placa: 'ASIG' },
      { fila: 4, documento: '3', nombre: 'C', placa: 'REV' },
      { fila: 5, documento: '4', nombre: 'D', placa: 'PC' },
      { fila: 6, documento: '5', nombre: 'E', placa: 'NOPE' },
      { fila: 7, documento: '', nombre: '', placa: '' },
    ]);
    expect(filas[0]).toMatchObject({ estado: 'VALIDO', idActivo: 1 });
    expect(filas[1].errores).toContain('Placa ya está asignada');
    expect(filas[2].errores[0]).toMatch(/no disponible/);
    expect(filas[3].errores).toContain('La placa no corresponde a una diadema');
    expect(filas[4].errores).toEqual(expect.arrayContaining(['Placa no existe', 'La persona ya tiene una diadema asignada']));
    expect(filas[5].errores).toEqual(['Documento vacío', 'Nombre vacío', 'Placa vacía']);
    expect(db.activo.findMany).toHaveBeenCalledTimes(1);
    expect(db.empleado.findMany).toHaveBeenCalledTimes(1);
  });

  it('detecta placas y documentos repetidos dentro del archivo', async () => {
    const { db, service } = servicio([activo(1, 'P1', 'DISPONIBLE'), activo(2, 'P2', 'DISPONIBLE')]);
    const filas = await service.evaluarFilas(db as never, [
      { fila: 2, documento: '1', nombre: 'A', placa: 'P1' },
      { fila: 3, documento: '2', nombre: 'B', placa: 'P1' },
      { fila: 4, documento: '2', nombre: 'C', placa: 'P2' },
    ]);
    expect(filas[0].errores[0]).toMatch(/Placa repetida.*2, 3/);
    expect(filas[1].errores.join()).toMatch(/Placa repetida/);
    expect(filas[2].errores.join()).toMatch(/Documento repetido/);
  });
});
