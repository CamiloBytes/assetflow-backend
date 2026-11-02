import { normalizarObjetoSql } from './objeto-sql.util';

describe('normalizarObjetoSql', () => {
  it.each([
    ['assesflow.vw_empleados', '[assesflow].[vw_empleados]'],
    ['[assesflow].[vw_empleados]', '[assesflow].[vw_empleados]'],
    ['RRHH.dbo.Empleados', '[RRHH].[dbo].[Empleados]'],
    ['  Empleados ', '[Empleados]'],
  ])('acepta %s', (entrada, esperado) => {
    expect(normalizarObjetoSql(entrada)).toBe(esperado);
  });

  it.each([
    ['x]; DROP TABLE empleados; --'],
    ['a.b.c.d'],
    ['vista con espacio'],
    ["tabla'"],
    [''],
    ['a..b'],
  ])('rechaza %s', (entrada) => {
    expect(() => normalizarObjetoSql(entrada)).toThrow();
  });
});
