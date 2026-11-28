import { ClasificacionMovimiento, EstadoActivo, TipoAfectacion, TipoMovimiento } from '@prisma/client';
import { RolNombre } from '../../../common/enums/rol.enum';
import {
  AccionPendiente,
  FallaFuncional,
  MetodoConfirmacionIdentidad,
  permisosRequeridos,
} from './devolucion.enums';
import { ETIQUETA_FALLA, ETIQUETA_METODO, ETIQUETA_TIPO_DANIO } from './preguntas-devolucion';
import { RespuestasDevolucion } from './respuestas-devolucion';

/**
 * Objeto consolidado de una devolución: respuestas + decisión + placa + auditoría.
 *
 * Es el ÚNICO lugar donde se arma esta información. Lo consumen la respuesta de la API
 * (PATCH /asignaciones/:id/devolucion, GET /asignaciones/:id/devolucion) y el generador del acta
 * de retorno, de modo que ninguno re-deriva observaciones ni estados por su cuenta.
 */

/** Lo que el backend decidió, calculado a partir de las respuestas (nunca enviado por el cliente). */
export interface DecisionDevolucion {
  resultado: ClasificacionMovimiento;
  estadoFinal: EstadoActivo;
  accionesPendientes: AccionPendiente[];
  observacionesGeneradas: string;
}

/** Respuestas tal como se persisten: sin la placa nueva, que vive en columnas de auditoría propias. */
export type RespuestasPersistidas = Omit<RespuestasDevolucion, 'nuevaPlaca'>;

/** Forma del JSON `Asignacion.checklistDevolucion` desde el cuestionario (versión 2). */
export interface ChecklistDevolucionPersistido {
  version: 2;
  respuestas: RespuestasPersistidas;
  decision: DecisionDevolucion;
}

export interface LineaInspeccion {
  etiqueta: string;
  valor: string;
}

export interface InformeDevolucion {
  idAsignacion: number;
  tipoMovimiento: TipoMovimiento;
  codigoOperacion: string | null;
  fechaDevolucion: Date | null;
  /** Quién realizó la devolución (usuario que generó el acta de la operación). */
  realizadaPor: { id: number; nombre: string | null } | null;
  activo: { id: number; placaEsperada: string };
  empleado: { id: number };
  estadoUnidad: 'FUNCIONAL' | 'NO_FUNCIONAL';
  respuestas: RespuestasPersistidas;
  resultado: ClasificacionMovimiento;
  estadoFinal: EstadoActivo;
  accionesPendientes: AccionPendiente[];
  permisosRequeridos: Partial<Record<AccionPendiente, RolNombre[]>>;
  observacionesGeneradas: string;
  placa: {
    esperada: string;
    recibida: string | null;
    coincide: boolean;
    anterior: string | null;
    nueva: string | null;
    cambiadaPor: { id: number; nombre: string | null } | null;
    fechaCambio: Date | null;
  };
  /** Líneas listas para mostrar en el acta (sección "Inspección"). */
  inspeccion: LineaInspeccion[];
  acta: { id: number } | null;
  /** LEGADO = devolución anterior al cuestionario, reconstruida con lo poco que se guardaba. */
  origen: 'CUESTIONARIO' | 'LEGADO';
}

export const ETIQUETA_RESULTADO: Record<ClasificacionMovimiento, string> = {
  DEVOLUCION_OK: 'Devolución sin novedad',
  DANO_FISICO: 'Unidad no funcional o con daño que afecta su funcionamiento',
  DESGASTE_USO: 'Desgaste por uso normal',
  DEFECTO: 'Defecto (no clasifica como daño ni desgaste)',
  PERDIDA: 'Pérdida o robo',
  SIN_DEVOLUCION: 'Sin devolución (empleado retirado)',
  DESCUENTO_YA_REALIZADO: 'Descuento ya realizado previamente',
  PENDIENTE_REVISION: 'Pendiente de revisión',
  DIADEMA_DIFERENTE: 'Se recibió una unidad distinta a la asignada',
  SIN_PLACA_CONFIRMADA: 'Sin placa, identidad confirmada: requiere replaquetado',
  SIN_PLACA_NO_IDENTIFICADA: 'Sin placa, no se pudo confirmar la unidad',
};

const ETIQUETA_ESTADO_FINAL: Record<EstadoActivo, string> = {
  RESERVADO_TRASLADO: 'Reservado para traslado',
  EN_TRANSITO: 'En tránsito',
  DISPONIBLE: 'Disponible',
  ASIGNADO: 'Asignado',
  EN_GARANTIA: 'En garantía',
  DADO_DE_BAJA: 'Dado de baja',
  EN_REVISION: 'En revisión',
};

const ETIQUETA_ACCION: Record<AccionPendiente, string> = {
  [AccionPendiente.REGISTRAR_NUEVA_PLACA]: 'registrar la nueva placa (replaquetado)',
  [AccionPendiente.VALIDAR_IDENTIDAD]: 'validar la identidad de la unidad recibida (sin placa)',
};

function listar(valores: string[]): string {
  return valores.join(', ');
}

function textoDanio(r: RespuestasPersistidas): string {
  const tipos = r.tiposDanio.map((t) => (t === TipoAfectacion.OTRO && r.observacionDanio ? `Otro: ${r.observacionDanio}` : ETIQUETA_TIPO_DANIO[t]));
  return listar(tipos);
}

function textoFallas(r: RespuestasPersistidas): string {
  const fallas = r.fallasPrincipales.map((f) =>
    f === FallaFuncional.OTRA_FALLA && r.descripcionFalla ? `Otra falla: ${r.descripcionFalla}` : ETIQUETA_FALLA[f],
  );
  return listar(fallas);
}

interface ContextoObservaciones {
  placaEsperada: string;
  placaRecibida: string | null;
  placaCoincide: boolean;
  placaNueva: string | null;
  decision: Omit<DecisionDevolucion, 'observacionesGeneradas'>;
}

/**
 * Redacta la observación de la devolución A PARTIR de las respuestas y de la decisión del backend.
 * El técnico no tiene que escribirla; lo que él agregue como complemento se anexa al final y nunca
 * cambia el resultado.
 */
export function generarObservaciones(r: RespuestasPersistidas, ctx: ContextoObservaciones): string {
  const frases: string[] = [];

  // --- Estado de la unidad ---
  if (r.funcional) {
    frases.push('La unidad fue recibida funcional.');
    if (!r.danioFisico) {
      frases.push('No presenta daño físico.');
    } else if (r.afectaFuncionamiento) {
      frases.push(`Presenta daño físico (${textoDanio(r)}) que afecta su funcionamiento, por lo que se trata como no funcional.`);
    } else {
      frases.push(`Presenta daño físico (${textoDanio(r)}), sin afectación funcional.`);
    }
  } else {
    frases.push('La unidad fue recibida no funcional.');
    const sinDanio = r.fallasPrincipales.filter((f) => f !== FallaFuncional.DANO_FISICO);
    if (sinDanio.length) {
      const otras = { ...r, fallasPrincipales: sinDanio };
      frases.push(`Falla principal: ${textoFallas(otras)}.`);
    }
    if (r.danioFisico) frases.push(`Presenta daño físico (${textoDanio(r)}).`);
  }
  if (!r.funcionalEfectivo && r.defectoFabricante === true) frases.push('Se reporta como defecto de fábrica.');

  // --- Identificación ---
  if (r.placaVisible) {
    frases.push(
      ctx.placaCoincide
        ? `La placa de identificación es visible (${ctx.placaRecibida}) y coincide con el activo registrado.`
        : `La placa de identificación es visible (${ctx.placaRecibida}) pero NO corresponde al activo asignado (${ctx.placaEsperada}).`,
    );
  } else {
    frases.push('La placa de identificación no es visible.');
    if (r.identidadConfirmada && r.metodoConfirmacion) {
      const obs = r.observacionMetodo ? `: ${r.observacionMetodo}` : '';
      frases.push(`La identidad de la unidad se confirmó por otro medio (${ETIQUETA_METODO[r.metodoConfirmacion]}${obs}).`);
    } else {
      frases.push('No fue posible confirmar la identidad de la unidad.');
      if (r.descripcionUnidadRecibida) frases.push(`Descripción de la unidad recibida: ${r.descripcionUnidadRecibida}.`);
      if (r.serialRecibido) frases.push(`Serial visible: ${r.serialRecibido}.`);
    }
  }

  // --- Resultado ---
  const { resultado, estadoFinal, accionesPendientes } = ctx.decision;
  if (ctx.placaNueva) frases.push(`Se registró la nueva placa ${ctx.placaNueva} (replaquetado).`);
  frases.push(`Resultado: ${ETIQUETA_RESULTADO[resultado]}. Estado final de la unidad: ${ETIQUETA_ESTADO_FINAL[estadoFinal]}.`);
  if (accionesPendientes.length) {
    frases.push(`Pendiente: ${accionesPendientes.map((a) => ETIQUETA_ACCION[a]).join(', ')}.`);
  }

  if (r.observacionesDevolucion) frases.push(`Observación del técnico: ${r.observacionesDevolucion}`);
  return frases.join(' ');
}

interface EntradaInforme {
  idAsignacion: number;
  tipoMovimiento: TipoMovimiento;
  codigoOperacion: string | null;
  fechaDevolucion: Date | null;
  realizadaPor: { id: number; nombre: string | null } | null;
  activo: { id: number; placaEsperada: string };
  idEmpleado: number;
  respuestas: RespuestasPersistidas;
  decision: DecisionDevolucion;
  placaRecibida: string | null;
  placaCoincide: boolean;
  placaAnterior: string | null;
  placaNueva: string | null;
  placaCambiadaPor: { id: number; nombre: string | null } | null;
  fechaCambioPlaca: Date | null;
  idActa: number | null;
  origen: 'CUESTIONARIO' | 'LEGADO';
}

function lineasInspeccion(e: EntradaInforme): LineaInspeccion[] {
  const r = e.respuestas;
  const lineas: LineaInspeccion[] = [
    { etiqueta: 'Tipo de movimiento', valor: e.tipoMovimiento === TipoMovimiento.CAMBIO ? 'CAMBIO' : 'DEVOLUCIÓN' },
    { etiqueta: 'Estado de la unidad', valor: r.funcionalEfectivo ? 'FUNCIONAL' : 'NO FUNCIONAL' },
    { etiqueta: 'Daño físico', valor: r.danioFisico ? 'Sí' : 'No' },
  ];
  if (r.danioFisico && r.tiposDanio.length) lineas.push({ etiqueta: 'Tipo de daño', valor: textoDanio(r) });
  if (r.afectaFuncionamiento !== null) {
    lineas.push({ etiqueta: 'El daño afecta el funcionamiento', valor: r.afectaFuncionamiento ? 'Sí' : 'No' });
  }
  const fallasSinDanio = r.fallasPrincipales.filter((f) => f !== FallaFuncional.DANO_FISICO);
  if (fallasSinDanio.length) lineas.push({ etiqueta: 'Falla principal', valor: textoFallas({ ...r, fallasPrincipales: fallasSinDanio }) });

  let estadoPlaca: string;
  if (!r.placaVisible) estadoPlaca = 'No visible';
  else estadoPlaca = e.placaCoincide ? 'Visible y coincide con el activo registrado' : `Visible, NO coincide (recibida ${e.placaRecibida}, esperada ${e.activo.placaEsperada})`;
  lineas.push({ etiqueta: 'Estado de la placa', valor: estadoPlaca });

  if (!r.placaVisible) {
    const metodo =
      r.identidadConfirmada && r.metodoConfirmacion
        ? `${ETIQUETA_METODO[r.metodoConfirmacion as MetodoConfirmacionIdentidad]}${r.observacionMetodo ? ` (${r.observacionMetodo})` : ''}`
        : 'No se pudo confirmar';
    lineas.push({ etiqueta: 'Método de identificación', valor: metodo });
  }
  if (e.placaNueva) lineas.push({ etiqueta: 'Placa nueva', valor: e.placaNueva });
  lineas.push({ etiqueta: 'Resultado de la devolución', valor: ETIQUETA_RESULTADO[e.decision.resultado] });
  return lineas;
}

export function construirInforme(e: EntradaInforme): InformeDevolucion {
  return {
    idAsignacion: e.idAsignacion,
    tipoMovimiento: e.tipoMovimiento,
    codigoOperacion: e.codigoOperacion,
    fechaDevolucion: e.fechaDevolucion,
    realizadaPor: e.realizadaPor,
    activo: e.activo,
    empleado: { id: e.idEmpleado },
    estadoUnidad: e.respuestas.funcionalEfectivo ? 'FUNCIONAL' : 'NO_FUNCIONAL',
    respuestas: e.respuestas,
    resultado: e.decision.resultado,
    estadoFinal: e.decision.estadoFinal,
    accionesPendientes: e.decision.accionesPendientes,
    permisosRequeridos: permisosRequeridos(e.decision.accionesPendientes),
    observacionesGeneradas: e.decision.observacionesGeneradas,
    placa: {
      esperada: e.activo.placaEsperada,
      recibida: e.placaRecibida,
      coincide: e.placaCoincide,
      anterior: e.placaAnterior,
      nueva: e.placaNueva,
      cambiadaPor: e.placaCambiadaPor,
      fechaCambio: e.fechaCambioPlaca,
    },
    inspeccion: lineasInspeccion(e),
    acta: e.idActa ? { id: e.idActa } : null,
    origen: e.origen,
  };
}

/** Fila de Asignacion (con sus relaciones) que informeDesdeAsignacion() sabe leer. */
export interface AsignacionParaInforme {
  id: number;
  idActivo: number;
  idEmpleado: number;
  fechaDevolucion: Date | null;
  codigoOperacion: string | null;
  clasificacionObservacion: ClasificacionMovimiento | null;
  observacionesDevolucion: string | null;
  placaCoincide: boolean | null;
  diademaFuncional: boolean | null;
  diademaIdentificada: boolean | null;
  tipoAfectacion: TipoAfectacion | null;
  checklistDevolucion: unknown;
  placaAnterior: string | null;
  placaNueva: string | null;
  fechaCambioPlaca: Date | null;
  usuarioPlaca?: { id: number; nombre: string | null } | null;
  activo: { numeroActivo: string; estado?: { nombreEstado: EstadoActivo } | null };
  activoRecibido?: { numeroActivo: string } | null;
  actas?: { id: number; tipoMovimiento: TipoMovimiento; usuario?: { id: number; nombre: string | null } | null }[];
}

type JsonObj = Record<string, unknown>;

function esChecklistV2(valor: unknown): valor is ChecklistDevolucionPersistido {
  return !!valor && typeof valor === 'object' && (valor as JsonObj).version === 2;
}

/**
 * Reconstruye lo poco que se guardaba antes del cuestionario (columnas planas + el JSON plano de la
 * versión anterior). No inventa respuestas: lo desconocido queda en null/false y el informe se marca
 * como LEGADO para que nadie lo lea como una inspección completa.
 */
function respuestasDesdeLegado(a: AsignacionParaInforme): RespuestasPersistidas {
  const plano = (a.checklistDevolucion && typeof a.checklistDevolucion === 'object' ? a.checklistDevolucion : {}) as JsonObj;
  const funcional = a.diademaFuncional ?? plano.funcional === true;
  const placaVisible = typeof plano.placaExiste === 'boolean' ? plano.placaExiste : a.diademaIdentificada == null;
  const identidadConfirmada = placaVisible ? null : (a.diademaIdentificada ?? null);
  return {
    funcional,
    danioFisico: !!a.tipoAfectacion || plano.afectacionFisica === true,
    tiposDanio: a.tipoAfectacion ? [a.tipoAfectacion] : [],
    observacionDanio: typeof plano.observacionAfectacion === 'string' ? plano.observacionAfectacion : null,
    afectaFuncionamiento: null,
    fallasPrincipales: [],
    descripcionFalla: typeof plano.descripcionFalla === 'string' ? plano.descripcionFalla : null,
    defectoFabricante: typeof plano.defectoFabricante === 'boolean' ? plano.defectoFabricante : null,
    placaVisible,
    numeroPlaca: typeof plano.numeroPlaca === 'string' ? plano.numeroPlaca : (a.activoRecibido?.numeroActivo ?? null),
    identidadConfirmada,
    metodoConfirmacion: null,
    observacionMetodo: null,
    observacionesDevolucion: a.observacionesDevolucion,
    funcionalEfectivo: funcional,
  };
}

function estadoFinalLegado(resultado: ClasificacionMovimiento): EstadoActivo {
  return resultado === ClasificacionMovimiento.DEVOLUCION_OK ? EstadoActivo.DISPONIBLE : EstadoActivo.EN_REVISION;
}

/** Arma el informe consolidado de una devolución ya procesada, desde lo que quedó persistido. */
export function informeDesdeAsignacion(a: AsignacionParaInforme): InformeDevolucion {
  const actaDelMovimiento = a.actas?.find((acta) => acta.tipoMovimiento !== TipoMovimiento.ASIGNACION) ?? null;

  let respuestas: RespuestasPersistidas;
  let decision: DecisionDevolucion;
  let origen: 'CUESTIONARIO' | 'LEGADO';
  if (esChecklistV2(a.checklistDevolucion)) {
    respuestas = a.checklistDevolucion.respuestas;
    decision = a.checklistDevolucion.decision;
    origen = 'CUESTIONARIO';
  } else {
    respuestas = respuestasDesdeLegado(a);
    const resultado = a.clasificacionObservacion ?? ClasificacionMovimiento.PENDIENTE_REVISION;
    decision = {
      resultado,
      estadoFinal: estadoFinalLegado(resultado),
      accionesPendientes: [],
      observacionesGeneradas: a.observacionesDevolucion ?? '',
    };
    origen = 'LEGADO';
  }

  return construirInforme({
    idAsignacion: a.id,
    tipoMovimiento: actaDelMovimiento?.tipoMovimiento ?? TipoMovimiento.DEVOLUCION,
    codigoOperacion: a.codigoOperacion,
    fechaDevolucion: a.fechaDevolucion,
    realizadaPor: actaDelMovimiento?.usuario ?? null,
    activo: { id: a.idActivo, placaEsperada: a.placaAnterior ?? a.activo.numeroActivo },
    idEmpleado: a.idEmpleado,
    respuestas,
    decision,
    placaRecibida: respuestas.numeroPlaca,
    placaCoincide: a.placaCoincide ?? false,
    placaAnterior: a.placaAnterior,
    placaNueva: a.placaNueva,
    placaCambiadaPor: a.usuarioPlaca ?? null,
    fechaCambioPlaca: a.fechaCambioPlaca,
    idActa: actaDelMovimiento?.id ?? null,
    origen,
  });
}
