import { armarPagina, metaPaginaEnIngles, paginarArreglo, paginarConsulta, paginarOpcional, resolverPaginacion } from './paginacion.util';

describe('paginacion', () => {
  it('usa 10 por página y página 1 por defecto', () => {
    expect(resolverPaginacion()).toEqual({ pagina: 1, limite: 10, skip: 0, take: 10 });
  });

  it('respeta el límite por defecto de estadísticas y el máximo', () => {
    expect(resolverPaginacion({}, 5).limite).toBe(5);
    expect(resolverPaginacion({ limite: 500 }, 5, 50).limite).toBe(50);
    expect(resolverPaginacion({ pagina: -3, limite: 0 })).toMatchObject({ pagina: 1, limite: 1 });
  });

  it('pagina un arreglo y calcula totalPaginas', () => {
    const todos = Array.from({ length: 23 }, (_, i) => i + 1);
    expect(paginarArreglo(todos, { pagina: 3 })).toEqual({ items: [21, 22, 23], total: 23, pagina: 3, limite: 10, totalPaginas: 3 });
    expect(paginarArreglo(todos, { pagina: 9 }).items).toEqual([]);
    expect(paginarArreglo([], {}).totalPaginas).toBe(0);
  });

  it('armarPagina no pierde el total', () => {
    expect(armarPagina(['a'], 41, { pagina: 2, limite: 20 }).totalPaginas).toBe(3);
  });

  it('paginarConsulta cuenta y trae con el rango calculado', async () => {
    const contar = jest.fn(async () => 25);
    const traer = jest.fn(async () => ['x', 'y']);
    const r = await paginarConsulta({ pagina: 2, limite: 5 }, contar, traer);
    expect(traer).toHaveBeenCalledWith({ skip: 5, take: 5 });
    expect(r).toEqual({ items: ['x', 'y'], total: 25, pagina: 2, limite: 5, totalPaginas: 5 });
    expect(metaPaginaEnIngles(r)).toEqual({ page: 2, limit: 5, total: 25, totalPages: 5 });
  });

  it('paginarOpcional devuelve todo sin parámetros y pagina si se piden', () => {
    const todos = Array.from({ length: 30 }, (_, i) => i);
    expect(paginarOpcional(todos, {})).toBe(todos);
    expect(paginarOpcional(todos, { pagina: 2 })).toMatchObject({ total: 30, pagina: 2, limite: 10 });
  });
});
