import { construirNombreActa } from './nombre-archivo.util';

describe('construirNombreActa', () => {
  it('usa <documento>-<consecutivo>.pdf', () => {
    expect(construirNombreActa({ documento: '1043136986', consecutivo: '711', version: 1 })).toBe('1043136986-711.pdf');
  });

  it('agrega la versión solo cuando es mayor a 1', () => {
    expect(construirNombreActa({ documento: '1043136986', consecutivo: '711', version: 2 })).toBe('1043136986-711-V2.pdf');
  });

  it('no permite separadores de ruta en el documento', () => {
    expect(construirNombreActa({ documento: '../10', consecutivo: '7', version: 1 })).not.toMatch(/[\\/]/);
  });

  it('falla si no hay documento', () => {
    expect(() => construirNombreActa({ documento: '', consecutivo: '7', version: 1 })).toThrow();
  });
});
