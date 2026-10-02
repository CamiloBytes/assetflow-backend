import { ClasificacionMovimiento, EstadoLaboral, TipoAsignacion } from '@prisma/client';

/**
 * Fila de la hoja ASIGNACION (cualquier libro/sede), ya parseada y con los campos clave
 * normalizados para conciliación. Los valores "originales" se conservan siempre (punto 5 del
 * requerimiento: nunca perder el dato crudo del Excel).
 */
export interface FilaAsignacion {
  cedula: string; // normalizada, usada como llave de conciliación
  cedulaOriginal: string;
  placa: string | null; // normalizada; null = la fila no trae placa (se reporta aparte)
  placaOriginal: string;
  fecha: Date;
  sede: string;
  procedimiento: string;
  tipoDiadema: string;
  campana: string | null;
  cargo: string | null;
  nombre: string;
  marca: string;
  serial: string | null;
  precio: number | null;
  tipoAsignacion: TipoAsignacion;
  observacion: string | null;
  tecnicoDocumento: string | null;
  tecnicoNombre: string | null;
  tecnicoCargo: string | null;
  estatusAgente: EstadoLaboral;
  archivoOrigen: string;
  hojaOrigen: string;
  filaExcel: number; // 1-based tal como se ve en Excel (incluye fila de encabezado)
}

/** Fila de la hoja RETORNO (cualquier libro/sede), ya parseada y normalizada. */
export interface FilaRetorno {
  cedula: string;
  cedulaOriginal: string;
  placa: string | null;
  placaOriginal: string;
  fecha: Date;
  sede: string;
  procedimiento: string;
  nombre: string;
  // Valor crudo de la columna ESTADO DIADEMA: "SIN NOVEDAD" | "CON NOVEDAD" | texto libre
  // (algunas filas reales traen una observación completa metida en esta columna por error de
  // captura) | null si viene vacía.
  estadoDiademaTexto: string | null;
  observacion: string | null;
  tecnicoDocumento: string | null;
  tecnicoNombre: string | null;
  tecnicoCargo: string | null;
  archivoOrigen: string;
  hojaOrigen: string;
  filaExcel: number;
}

/** Fila descartada antes de entrar al motor de conciliación (datos insuficientes). */
export interface FilaOmitida {
  tipo: 'ASIGNACION' | 'RETORNO';
  motivo: 'SIN_CEDULA' | 'SIN_PLACA' | 'SIN_FECHA' | 'SIN_NOMBRE' | 'FECHA_INVALIDA' | 'NO_ES_DIADEMA';
  archivoOrigen: string;
  hojaOrigen: string;
  filaExcel: number;
  detalle: string;
}

/** Resultado de conciliar una asignación con (o sin) su devolución correspondiente. */
export interface ParConciliado {
  cedula: string;
  nombre: string;
  asignacion: FilaAsignacion;
  retorno: FilaRetorno | null; // null = SIN_DEVOLUCION (nunca se cerró en los datos cargados)
  resultado: ClasificacionMovimiento;
  motivo: string;
  placaCoincide: boolean | null; // null cuando no aplica (ej. sin placa devuelta)
  // true = la placa devuelta no coincide con la asignada, pero se explica por el patrón real
  // "CAMBIO DE DIADEMA" (persona con una sola asignación abierta, entrega la unidad vieja el
  // mismo día que recibe una nueva por una fila de ASIGNACION separada) — NO se trata como
  // diadema diferente/baja+descuento, ver motor.ts:elegirAsignacionParaCerrar().
  esReemplazoAdministrativo: boolean;
  requiereBaja: boolean;
  requiereDescuento: boolean;
}

/** Devolución que no pudo emparejarse con ninguna asignación (huérfana o ambigua). */
export interface RetornoOrfano {
  retorno: FilaRetorno;
  motivo: string;
}

export interface DuplicadoDetectado {
  tipo: 'DUPLICADO_CONFIRMADO' | 'POSIBLE_DUPLICADO';
  entidad: 'ASIGNACION' | 'RETORNO';
  filas: (FilaAsignacion | FilaRetorno)[];
  motivo: string;
}

export interface AnomaliaDetectada {
  tipo: string;
  motivo: string;
  detalle: Record<string, unknown>;
}

export interface ResumenConciliacion {
  totalAsignaciones: number;
  totalRetornos: number;
  conciliados: Record<string, number>; // por ClasificacionMovimiento
  retornosOrfanos: number;
  duplicadosAsignacion: number;
  duplicadosRetorno: number;
  anomalias: number;
}

export interface ResultadoConciliacion {
  pares: ParConciliado[];
  retornosOrfanos: RetornoOrfano[];
  duplicadosAsignacion: DuplicadoDetectado[];
  duplicadosRetorno: DuplicadoDetectado[];
  anomalias: AnomaliaDetectada[];
  resumen: ResumenConciliacion;
}
