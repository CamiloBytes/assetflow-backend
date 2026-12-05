export type SedeActa = { id: number; codigo: string; nombre: string; ciudad: string | null };

export type ElementoActa = {
  /** Las actas guardadas antes del resumen por categoría pueden omitirla. */
  categoria?: string | null;
  descripcion: string | null;
  modelo: string | null;
  marca: string | null;
  serial: string | null;
  placa: string;
};

/**
 * Instantánea documental de un paso del traslado (columnas JSON `acta_salida` / `acta_entrada`).
 * Se escribe una sola vez, en la transacción del paso. `elementos` / `propiedadElementos` pueden
 * faltar solo en traslados anteriores a este formato: ahí la descarga responde 409.
 */
export type ActaTrasladoSnapshot = {
  version: 1;
  etapa: 'SALIDA' | 'ENTRADA';
  sedeOrigen: SedeActa;
  sedeDestino: SedeActa;
  /** Ciudad de la sede del paso (origen en la salida, destino en la entrada). null = sin registrar. */
  ciudad: string | null;
  /** Instante del paso confirmado, ISO UTC; el PDF lo muestra en horario de Colombia. */
  fecha: string | null;
  /** Fecha documental AAAA-MM-DD. La corrección se guarda en la salida. */
  fechaActa?: string;
  /** Vacío en la entrada provisional (antes de recibir): el vigilante lo escribe a mano. */
  nombreVigilante: string;
  propiedadElementos: 'ATLANTIC' | 'TERCERO' | null;
  nombreTercero: string | null;
  observaciones: string | null;
  elementos: ElementoActa[] | null;
  /** Solo en la salida: vigilante de la sede destino declarado de antemano; sale impreso en la entrada provisional. */
  vigilanteEntradaPrevisto?: string | null;
};
