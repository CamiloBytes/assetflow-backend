export const LIMITE_DEFECTO = 10;
export const LIMITE_ESTADISTICAS = 5;
export const LIMITE_MAXIMO = 100;

export interface PaginacionQuery {
  pagina?: number;
  limite?: number;
}

export interface MetaPagina {
  total: number;
  pagina: number;
  limite: number;
  totalPaginas: number;
}

export interface Pagina<T> extends MetaPagina {
  items: T[];
}

export function resolverPaginacion(q: PaginacionQuery = {}, defecto = LIMITE_DEFECTO, maximo = LIMITE_MAXIMO) {
  const pagina = Math.max(1, Math.floor(q.pagina ?? 1));
  const limite = Math.min(maximo, Math.max(1, Math.floor(q.limite ?? defecto)));
  return { pagina, limite, skip: (pagina - 1) * limite, take: limite };
}

export function armarPagina<T>(items: T[], total: number, p: { pagina: number; limite: number }): Pagina<T> {
  return { items, total, pagina: p.pagina, limite: p.limite, totalPaginas: Math.ceil(total / p.limite) };
}

/** Pagina un arreglo ya cargado en memoria (listas acotadas). */
export function paginarArreglo<T>(todos: T[], q?: PaginacionQuery, defecto = LIMITE_DEFECTO, maximo = LIMITE_MAXIMO): Pagina<T> {
  const p = resolverPaginacion(q, defecto, maximo);
  return armarPagina(todos.slice(p.skip, p.skip + p.take), todos.length, p);
}

/** Pagina una consulta Prisma en BD: `contar` y `traer` (con `skip`/`take`) corren en paralelo con el mismo `where`. */
export async function paginarConsulta<T>(
  q: PaginacionQuery | undefined,
  contar: () => Promise<number>,
  traer: (rango: { skip: number; take: number }) => Promise<T[]>,
  defecto = LIMITE_DEFECTO,
  maximo = LIMITE_MAXIMO,
): Promise<Pagina<T>> {
  const p = resolverPaginacion(q, defecto, maximo);
  const [total, items] = await Promise.all([contar(), traer({ skip: p.skip, take: p.take })]);
  return armarPagina(items, total, p);
}

/** Pagina solo si el cliente pidió `pagina` o `limite`; si no, devuelve la lista completa (catálogos para selects). */
export function paginarOpcional<T>(todos: T[], q?: PaginacionQuery): T[] | Pagina<T> {
  return q?.pagina !== undefined || q?.limite !== undefined ? paginarArreglo(todos, q) : todos;
}

/** Metadatos para las rutas existentes que publican la paginación en inglés. */
export function metaPaginaEnIngles({ pagina, limite, total, totalPaginas }: MetaPagina) {
  return { page: pagina, limit: limite, total, totalPages: totalPaginas };
}
