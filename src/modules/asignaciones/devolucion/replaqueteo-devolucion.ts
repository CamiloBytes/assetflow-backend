import { ClasificacionMovimiento, EstadoActivo, Prisma } from '@prisma/client';
import { AccionPendiente } from './devolucion.enums';
import { ChecklistDevolucionPersistido, DecisionDevolucion, generarObservaciones } from './informe-devolucion';

/**
 * Cierra el "pendiente de replaquetado" de una devolución SIN_PLACA_CONFIRMADA una vez que la unidad
 * ya recibió su placa: anota quién y cuándo, y deja la decisión del informe como DISPONIBLE y sin
 * acciones pendientes. La comparten la aprobación de la Solicitud REPLAQUETEO que nació de esa
 * devolución y el atajo `PATCH /asignaciones/:id/replaquetear`, para que el informe nunca quede
 * diciendo "pendiente" cuando la unidad ya tiene placa.
 *
 * Devuelve `false` (sin tocar nada) si la devolución no está pendiente: otra vía ya la cerró, o no
 * es de ese tipo. La reclamación es un update condicional: dos cierres simultáneos no pueden ganar
 * los dos.
 */
export async function cerrarPendienteDeReplaqueteo(
  tx: Prisma.TransactionClient,
  p: { asignacionId: number; placaAnterior: string; placa: string; usuarioId: number },
): Promise<boolean> {
  const asignacion = await tx.asignacion.findUnique({ where: { id: p.asignacionId } });
  if (!asignacion || asignacion.clasificacionObservacion !== ClasificacionMovimiento.SIN_PLACA_CONFIRMADA || asignacion.placaNueva) {
    return false;
  }
  const checklist = asignacion.checklistDevolucion as unknown as ChecklistDevolucionPersistido | null;
  if (!checklist || checklist.version !== 2) return false;

  const reclamada = await tx.asignacion.updateMany({
    where: { id: p.asignacionId, placaNueva: null },
    data: { placaAnterior: p.placaAnterior, placaNueva: p.placa, idUsuarioPlaca: p.usuarioId, fechaCambioPlaca: new Date() },
  });
  if (reclamada.count === 0) return false;

  const decisionBase = {
    resultado: checklist.decision.resultado,
    estadoFinal: EstadoActivo.DISPONIBLE,
    accionesPendientes: [] as AccionPendiente[],
  };
  const decision: DecisionDevolucion = {
    ...decisionBase,
    observacionesGeneradas: generarObservaciones(checklist.respuestas, {
      placaEsperada: p.placaAnterior,
      placaRecibida: checklist.respuestas.numeroPlaca,
      placaCoincide: false,
      placaNueva: p.placa,
      decision: decisionBase,
    }),
  };
  await tx.asignacion.update({
    where: { id: p.asignacionId },
    data: {
      checklistDevolucion: { ...checklist, decision } as unknown as Prisma.InputJsonValue,
      observacionesDevolucion: decision.observacionesGeneradas,
    },
  });
  return true;
}
