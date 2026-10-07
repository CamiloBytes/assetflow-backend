import { ClasificacionMovimiento, EstadoActivo, TipoMovimiento } from '@prisma/client';
import { RolNombre } from '../../../common/enums/rol.enum';
import { DevolucionDto } from '../dto/devolucion.dto';
import { AsignacionParaInforme, DecisionDevolucion, generarObservaciones } from './informe-devolucion';
import { normalizarRespuestasDevolucion, paraPersistir } from './respuestas-devolucion';

/**
 * Arma una fila de Asignacion "ya devuelta con el cuestionario", tal como la deja devolver(), para
 * los tests que consumen el informe (acta, auditoría) sin pasar por la base de datos.
 */
export function asignacionDevueltaConCuestionario(
  dto: DevolucionDto,
  decisionBase: { resultado: ClasificacionMovimiento; estadoFinal: EstadoActivo },
  extra: Partial<AsignacionParaInforme> = {},
): AsignacionParaInforme {
  const respuestas = paraPersistir(normalizarRespuestasDevolucion(dto, RolNombre.TECNICO));
  const base = { ...decisionBase, accionesPendientes: [] };
  const decision: DecisionDevolucion = {
    ...base,
    observacionesGeneradas: generarObservaciones(respuestas, {
      placaEsperada: 'DIA-001',
      placaRecibida: respuestas.numeroPlaca,
      placaCoincide: respuestas.placaVisible && respuestas.numeroPlaca === 'DIA-001',
      placaNueva: null,
      decision: base,
    }),
  };
  return {
    id: 10,
    idActivo: 1,
    idEmpleado: 100,
    fechaDevolucion: new Date('2026-10-08T15:00:00Z'),
    codigoOperacion: 'MOV-2026-000042',
    clasificacionObservacion: decisionBase.resultado,
    observacionesDevolucion: decision.observacionesGeneradas,
    placaCoincide: true,
    diademaFuncional: respuestas.funcionalEfectivo,
    diademaIdentificada: null,
    tipoAfectacion: respuestas.tiposDanio[0] ?? null,
    checklistDevolucion: { version: 2, respuestas, decision },
    placaAnterior: null,
    placaNueva: null,
    fechaCambioPlaca: null,
    usuarioPlaca: null,
    activo: { numeroActivo: 'DIA-001' },
    activoRecibido: null,
    actas: [{ id: 77, tipoMovimiento: TipoMovimiento.DEVOLUCION, usuario: { id: 7, nombre: 'Tecnico Prueba' } }],
    ...extra,
  };
}
