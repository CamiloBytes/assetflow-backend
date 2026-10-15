import { paginarListas } from './paginar-listas.util';

describe('paginarListas', () => {
  const datos = { total: 12, filas: Array.from({ length: 12 }, (_, i) => i), serie: [1, 2, 3, 4, 5, 6, 7], mapa: { a: 1 } };

  it('pagina de 5 en 5 y deja la meta por lista sin tocar el resto', () => {
    const r = paginarListas(datos, ['filas'], { pagina: 3 });
    expect(r.filas).toEqual([10, 11]);
    expect(r.paginacion.filas).toEqual({ total: 12, pagina: 3, limite: 5, totalPaginas: 3 });
    expect(r.serie).toHaveLength(7); // lo no listado no se pagina
    expect(r.mapa).toEqual({ a: 1 });
    expect(r.total).toBe(12);
  });

  it('respeta limite del cliente (tope 50) y el defecto indicado', () => {
    expect(paginarListas(datos, ['filas'], { limite: 500 }).paginacion.filas.limite).toBe(50);
    expect(paginarListas(datos, ['filas'], {}, 10).filas).toHaveLength(10);
  });

  it('ignora claves ausentes o que no son listas', () => {
    const r = paginarListas(datos, ['noExiste', 'mapa'], {});
    expect(r.paginacion).toEqual({});
  });
});
