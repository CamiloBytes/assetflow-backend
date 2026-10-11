import { LIMITE_ESTADISTICAS, MetaPagina, PaginacionQuery, paginarArreglo } from './paginacion.util';

const LIMITE_MAXIMO_LISTAS = 50;

/**
 * Pagina (de `defecto` en `defecto`; 5 en estadísticas) las listas tabulares de una respuesta agregada (estadísticas, costos).
 * Cada lista sigue siendo un arreglo con los elementos de la página; la meta va en `paginacion[clave]`.
 * Las claves ausentes se ignoran.
 */
export function paginarListas<T extends object>(
  resultado: T,
  claves: Array<Extract<keyof T, string> | (string & {})>,
  q: PaginacionQuery,
  defecto = LIMITE_ESTADISTICAS,
): T & { paginacion: Record<string, MetaPagina> } {
  const salida = { ...resultado } as Record<string, unknown>;
  const paginacion: Record<string, MetaPagina> = {};
  for (const clave of claves) {
    const lista = salida[clave];
    if (!Array.isArray(lista)) continue;
    const { items, ...meta } = paginarArreglo(lista, q, defecto, LIMITE_MAXIMO_LISTAS);
    salida[clave] = items;
    paginacion[clave] = meta;
  }
  return { ...(salida as T), paginacion };
}
