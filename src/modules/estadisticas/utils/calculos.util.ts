/** Utilidades puras de estadísticas: sin Prisma ni dominio, para reutilizarlas en cualquier métrica. */

export const DIA_MS = 86_400_000;

export const redondear = (n: number, decimales = 1) => {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
};

export const promedio = (valores: number[]) => (valores.length ? valores.reduce((s, v) => s + v, 0) / valores.length : 0);

export const porcentaje = (parte: number, total: number) => (total > 0 ? redondear((parte / total) * 100) : 0);

export const diasEntre = (desde: Date, hasta: Date) => (hasta.getTime() - desde.getTime()) / DIA_MS;

export const fechaISO = (fecha: Date) => fecha.toISOString().split('T')[0];

export function resolverPeriodo(filtros: { desde?: string; hasta?: string }, diasPorDefecto = 30) {
  const hasta = filtros.hasta ? new Date(filtros.hasta) : new Date();
  const desde = filtros.desde ? new Date(filtros.desde) : new Date(hasta.getTime() - diasPorDefecto * DIA_MS);
  return { desde, hasta };
}

export function mesKey(fecha: Date): string {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
}

/** Claves 'YYYY-MM' de los `n` meses completos anteriores al de `ahora` (el más antiguo primero). */
export function mesesCompletosPrevios(ahora: Date, n: number): string[] {
  return Array.from({ length: n }, (_, i) => mesKey(new Date(ahora.getFullYear(), ahora.getMonth() - (n - i), 1)));
}

/** Cuenta elementos por la clave que devuelva `clave`. */
export function contarPor<T>(items: T[], clave: (item: T) => string): Record<string, number> {
  const conteo: Record<string, number> = {};
  for (const item of items) conteo[clave(item)] = (conteo[clave(item)] ?? 0) + 1;
  return conteo;
}

/** Acumula `items` en el mapa mes -> valor (creado con `crear` la primera vez que aparece el mes). */
export function acumularPorMes<T, V>(mapa: Map<string, V>, items: T[], fecha: (item: T) => Date, crear: () => V, sumar: (valor: V, item: T) => void) {
  for (const item of items) {
    const mes = mesKey(fecha(item));
    let valor = mapa.get(mes);
    if (!valor) mapa.set(mes, (valor = crear()));
    sumar(valor, item);
  }
  return mapa;
}

export const mesesOrdenados = <V extends object>(mapa: Map<string, V>) =>
  [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mes, valor]) => ({ mes, ...valor }));

export interface EntradaCompra {
  /** Asignaciones nuevas por mes (promedio de los meses completos). */
  demandaMensual: number;
  /** Unidades que vuelven reutilizables al stock por mes (devoluciones sin novedad). */
  reutilizablesMensual: number;
  /** Unidades disponibles hoy; 0 si no aplica (el stock no tiene sede). */
  disponibles: number;
  margenPct: number;
  /** Horizonte en meses: 1 = próximo mes, 6 = próximo semestre. */
  meses: number;
}

/** comprar = máx(0, ceil(demanda × meses × (1 + margen) − (disponibles + reutilizables × meses))) */
export function calcularCompra(e: EntradaCompra) {
  const demandaProyectada = e.demandaMensual * e.meses;
  const necesidad = demandaProyectada * (1 + e.margenPct / 100);
  const oferta = e.disponibles + e.reutilizablesMensual * e.meses;
  return {
    demandaProyectada: redondear(demandaProyectada),
    necesidadConMargen: redondear(necesidad),
    ofertaEstimada: redondear(oferta),
    unidadesRecomendadas: Math.max(0, Math.ceil(necesidad - oferta - 1e-9)),
  };
}
