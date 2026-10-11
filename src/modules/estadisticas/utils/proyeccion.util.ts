/**
 * Utilidades puras de series mensuales y proyección de compra. Son independientes del dominio
 * (diademas, PC, pantallas, licencias...) para que cualquier estadística nueva las reutilice.
 */

export const redondear = (n: number, decimales = 1) => {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
};

export function mesKey(fecha: Date): string {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
}

/** Claves 'YYYY-MM' de los `n` meses completos anteriores al mes de `ahora` (más antiguo primero). */
export function mesesCompletosPrevios(ahora: Date, n: number): string[] {
  const claves: string[] = [];
  for (let i = n; i >= 1; i--) claves.push(mesKey(new Date(ahora.getFullYear(), ahora.getMonth() - i, 1)));
  return claves;
}

export interface EntradaCompra {
  /** Asignaciones nuevas por mes (promedio de los meses completos analizados). */
  demandaMensual: number;
  /** Unidades que vuelven al stock reutilizables por mes (p. ej. devoluciones SIN_NOVEDAD, promedio). */
  reutilizablesMensual: number;
  /** Unidades disponibles hoy. Si no aplica (filtro por sede, el stock no tiene sede) va en 0. */
  disponibles: number;
  margenPct: number;
  /** Horizonte en meses: 1 = próximo mes, 6 = próximo semestre. */
  meses: number;
}

/**
 * Unidades a comprar para cubrir `meses`:
 *   necesidad = demanda × meses × (1 + margen)
 *   oferta    = disponibles + reutilizables × meses     (lo que ya tenemos o va a volver al stock)
 *   comprar   = max(0, ceil(necesidad − oferta))
 */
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

