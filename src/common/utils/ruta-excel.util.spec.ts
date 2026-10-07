import { BadRequestException } from '@nestjs/common';
import { resolverRutaExcelConfinada } from './ruta-excel.util';

const RAIZ = '/srv/importaciones';

describe('resolverRutaExcelConfinada', () => {
  it('resuelve una ruta relativa dentro de la raíz', () => {
    expect(resolverRutaExcelConfinada('2026/carga.xlsx', RAIZ)).toBe('/srv/importaciones/2026/carga.xlsx');
  });

  it('normaliza una ruta interna sin salirse de la raíz', () => {
    expect(resolverRutaExcelConfinada('./2026/./carga.xlsx', RAIZ)).toBe('/srv/importaciones/2026/carga.xlsx');
  });

  it.each([
    ['/etc/passwd'],
    ['/srv/importaciones/../secreto.xlsx'],
    ['../../etc/passwd'],
    ['..\\..\\windows\\win.ini'],
  ])('rechaza la ruta absoluta o con traversal: %s', (ruta) => {
    expect(() => resolverRutaExcelConfinada(ruta, RAIZ)).toThrow(BadRequestException);
  });

  it('rechaza una ruta con segmentos .. aunque no salga de la raíz', () => {
    expect(() => resolverRutaExcelConfinada('2026/../2026/carga.xlsx', RAIZ)).toThrow(BadRequestException);
  });

  it('rechaza una ruta de Windows absoluta', () => {
    expect(() => resolverRutaExcelConfinada('C:\\secreto\\carga.xlsx', RAIZ)).toThrow(BadRequestException);
  });

  it('rechaza una extensión que no sea .xlsx', () => {
    expect(() => resolverRutaExcelConfinada('2026/carga.xls', RAIZ)).toThrow(BadRequestException);
    expect(() => resolverRutaExcelConfinada('2026/carga.xlsx.exe', RAIZ)).toThrow(BadRequestException);
    expect(() => resolverRutaExcelConfinada('2026/carga', RAIZ)).toThrow(BadRequestException);
  });

  it('rechaza una ruta vacía o solo espacios', () => {
    expect(() => resolverRutaExcelConfinada('', RAIZ)).toThrow(BadRequestException);
    expect(() => resolverRutaExcelConfinada('   ', RAIZ)).toThrow(BadRequestException);
  });

  it('no acepta un nombre de archivo que sea un prefijo del directorio hermano', () => {
    expect(() => resolverRutaExcelConfinada('../importaciones-secretas/carga.xlsx', RAIZ)).toThrow(
      BadRequestException,
    );
  });

  it('no revela la raíz del servidor en el mensaje de error', () => {
    expect(() => resolverRutaExcelConfinada('/etc/passwd', RAIZ)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(RAIZ) }) as never,
    );
  });
});