/**
 * Motor de conciliación histórica ASIGNACION <-> RETORNO de diademas.
 *
 * Puro (sin Prisma, sin I/O): recibe filas ya normalizadas (ver tipos.ts/normalizadores.ts) y
 * devuelve un resultado estructurado. Esto permite probarlo exhaustivamente con datos de mentira
 * (ver motor.spec.ts) sin tocar la base de datos, y reutilizarlo igual en modo dry-run y en la
 * carga real (el orquestador — import-historico-diademas.ts — es el único que sabe de Prisma).
 *
 * Regla de negocio central (punto 1 del requerimiento): la conciliación se hace por
 * CÉDULA + PLACA + orden cronológico de cada evento, nunca "placa -> una persona" ni
 * "cédula -> una diadema". Cada asignación es un evento histórico independiente.
 *
 * Hallazgo del análisis real de los Excel (ver conversación de diseño): entre 30% y 40% de las
 * devoluciones de una persona con una sola asignación abierta traen una placa que NO coincide
 * con la asignada. Casi todos esos casos son el patrón real "CAMBIO DE DIADEMA": el empleado
 * entrega la unidad VIEJA (la placa que aparece en RETORNO) el mismo día que recibe una nueva
 * por una fila de ASIGNACION separada. Tratar esto como "diadema diferente" (que dispara
 * baja+descuento en el ciclo de vida real, ver AsignacionesService.devolver()) generaría cientos
 * de bajas/descuentos falsos sobre datos históricos que en realidad son reemplazos normales.
 * Por eso la regla de emparejamiento (elegirAsignacionParaCerrar) prioriza SIEMPRE la placa
 * exacta, y solo cuando hay una única asignación abierta para esa persona (sin ambigüedad de
 * a cuál se refiere el evento) la cierra aunque la placa no coincida, marcándola como
 * "reemplazo administrativo" en vez de "diadema diferente". Con más de una asignación abierta
 * y ninguna coincidencia de placa, el motor NO adivina: el retorno queda huérfano para revisión
 * manual (punto 13 del requerimiento).
 */
import { ClasificacionMovimiento, EstadoLaboral } from '@prisma/client';
import { ClasificarObservacionService } from '../../../src/modules/empleados/integrations/clasificar-observacion.service';
import { combinarTextos } from './normalizadores';
import {
  AnomaliaDetectada,
  DuplicadoDetectado,
  FilaAsignacion,
  FilaRetorno,
  ParConciliado,
  ResultadoConciliacion,
  ResumenConciliacion,
  RetornoOrfano,
} from './tipos';

// Sin dependencias inyectadas (ver clasificar-observacion.service.ts): se puede instanciar
// directamente fuera de Nest para reutilizar exactamente la misma regla de negocio que usa
// RevisarDescuentosService en producción, en vez de duplicar las listas de palabras clave.
const clasificadorObservacion = new ClasificarObservacionService();

interface AsignacionAbierta {
  fila: FilaAsignacion;
  placa: string | null;
}

type EventoTimeline =
  | { tipo: 'ASIGNACION'; fecha: Date; cedula: string; asignacion: FilaAsignacion }
  | { tipo: 'RETORNO'; fecha: Date; cedula: string; retorno: FilaRetorno };

export function conciliar(
  todasLasAsignaciones: FilaAsignacion[],
  todosLosRetornos: FilaRetorno[],
): ResultadoConciliacion {
  const { unicas: asignaciones, duplicados: duplicadosAsignacion } = detectarDuplicados(
    todasLasAsignaciones,
    (a) => `${a.cedula}|${a.placa}|${fechaKey(a.fecha)}`,
    'ASIGNACION',
  );
  const { unicas: retornos, duplicados: duplicadosRetorno } = detectarDuplicados(
    todosLosRetornos,
    (r) => `${r.cedula}|${r.placa}|${fechaKey(r.fecha)}`,
    'RETORNO',
  );

  const pares: ParConciliado[] = [];
  const retornosOrfanos: RetornoOrfano[] = [];
  const anomalias: AnomaliaDetectada[] = [];

  // Un único stream de eventos ordenado globalmente por fecha (nunca por empleado primero): la
  // detección de "placa reasignada sin devolución previa" cruza personas distintas, así que
  // necesita ver los eventos de TODOS los empleados intercalados en su orden cronológico real,
  // no el historial completo de un empleado seguido del historial completo del siguiente.
  const eventos: EventoTimeline[] = [
    ...asignaciones.map((asignacion): EventoTimeline => ({ tipo: 'ASIGNACION', fecha: asignacion.fecha, cedula: asignacion.cedula, asignacion })),
    ...retornos.map((retorno): EventoTimeline => ({ tipo: 'RETORNO', fecha: retorno.fecha, cedula: retorno.cedula, retorno })),
  ].sort((x, y) => {
    const diff = x.fecha.getTime() - y.fecha.getTime();
    if (diff !== 0) return diff;
    if (x.tipo === y.tipo) return 0;
    // Mismo día, mismo empleado: se procesa primero la devolución (entrega la vieja) y luego la
    // asignación (recibe la nueva) — así el patrón "CAMBIO DE DIADEMA" del mismo día cierra
    // correctamente la asignación anterior antes de abrir la siguiente. Para empleados distintos
    // el orden relativo en el mismo día no afecta la corrección de la conciliación de cada uno.
    return x.tipo === 'RETORNO' ? -1 : 1;
  });

  const abiertasPorCedula = new Map<string, AsignacionAbierta[]>();
  // Punto 12/16 del requerimiento: qué placa está actualmente "en la calle" y con quién, para
  // detectar una asignación nueva de una placa que nunca se vio devolver (anomalía a revisar,
  // no se bloquea el proceso por esto — se reporta y se continúa, punto 26).
  const placaAbiertaGlobal = new Map<string, { cedula: string; fila: FilaAsignacion }>();

  for (const evento of eventos) {
    if (evento.tipo === 'ASIGNACION') {
      const fila = evento.asignacion;
      const abiertas = abiertasPorCedula.get(fila.cedula) ?? [];

      if (fila.placa && placaAbiertaGlobal.has(fila.placa)) {
        const anterior = placaAbiertaGlobal.get(fila.placa)!;
        if (anterior.cedula !== fila.cedula) {
          anomalias.push({
            tipo: 'PLACA_REASIGNADA_SIN_DEVOLUCION_PREVIA',
            motivo:
              `La placa "${fila.placaOriginal}" se asigna a ${fila.cedula} el ${fechaKey(fila.fecha)} sin que exista ` +
              `un registro de devolución de su tenedor anterior (cédula ${anterior.cedula}, asignada ${fechaKey(anterior.fila.fecha)}).`,
            detalle: {
              placa: fila.placaOriginal,
              cedulaNueva: fila.cedula,
              cedulaAnterior: anterior.cedula,
              fecha: fechaKey(fila.fecha),
            },
          });
        }
      }

      abiertas.push({ fila, placa: fila.placa });
      abiertasPorCedula.set(fila.cedula, abiertas);
      if (fila.placa) placaAbiertaGlobal.set(fila.placa, { cedula: fila.cedula, fila });
      continue;
    }

    const retorno = evento.retorno;
    const abiertas = abiertasPorCedula.get(retorno.cedula) ?? [];
    const elegida = elegirAsignacionParaCerrar(abiertas, retorno);

    if (!elegida) {
      retornosOrfanos.push({
        retorno,
        motivo:
          abiertas.length === 0
            ? 'No hay ninguna asignación abierta para esta persona en los datos cargados (posible asignación previa al período importado, o de un archivo aún no cargado).'
            : `Hay ${abiertas.length} asignaciones abiertas para esta persona y ninguna coincide con la placa devuelta ("${retorno.placaOriginal}"); no se puede determinar cuál cerrar sin adivinar.`,
      });
      continue;
    }

    const { asignacionAbierta, esReemplazoAdministrativo } = elegida;
    pares.push(clasificarPar(asignacionAbierta.fila, retorno, esReemplazoAdministrativo));

    const idx = abiertas.indexOf(asignacionAbierta);
    abiertas.splice(idx, 1);
    if (asignacionAbierta.placa) placaAbiertaGlobal.delete(asignacionAbierta.placa);
  }

  // Lo que sigue abierto al terminar todo el stream: sin devolución en los datos cargados. No se
  // decide aquí si eso significa "sigue vigente" o "hay que descontar" — eso ya lo resuelve
  // RevisarDescuentosService (empleados INACTIVO) en producción; el motor solo deja la
  // clasificación correcta para que ese cruce funcione igual sobre datos históricos.
  for (const abiertas of abiertasPorCedula.values()) {
    for (const abierta of abiertas) {
      pares.push({
        cedula: abierta.fila.cedula,
        nombre: abierta.fila.nombre,
        asignacion: abierta.fila,
        retorno: null,
        resultado: ClasificacionMovimiento.SIN_DEVOLUCION,
        motivo:
          abierta.fila.estatusAgente === EstadoLaboral.INACTIVO
            ? 'Empleado inactivo/retirado sin registro de devolución de esta diadema en los datos cargados.'
            : 'Sin registro de devolución en los datos cargados (puede seguir vigente hoy).',
        placaCoincide: null,
        esReemplazoAdministrativo: false,
        requiereBaja: false,
        requiereDescuento: abierta.fila.estatusAgente === EstadoLaboral.INACTIVO,
      });
    }
  }

  const resumen = construirResumen(pares, retornosOrfanos, duplicadosAsignacion, duplicadosRetorno, anomalias, todasLasAsignaciones.length, todosLosRetornos.length);

  return { pares, retornosOrfanos, duplicadosAsignacion, duplicadosRetorno, anomalias, resumen };
}

/**
 * Decide a qué asignación abierta (si alguna) cierra un evento de retorno. Nunca elige "la
 * primera que encuentra" (punto 8 del requerimiento): prioriza coincidencia exacta de placa, y
 * solo recurre a "única abierta" cuando no hay ambigüedad posible sobre a cuál se refiere.
 */
function elegirAsignacionParaCerrar(
  abiertas: AsignacionAbierta[],
  retorno: FilaRetorno,
): { asignacionAbierta: AsignacionAbierta; esReemplazoAdministrativo: boolean } | null {
  if (abiertas.length === 0) return null;

  if (retorno.placa) {
    const exacta = abiertas.find((a) => a.placa === retorno.placa);
    if (exacta) return { asignacionAbierta: exacta, esReemplazoAdministrativo: false };
  }

  if (abiertas.length === 1) {
    return { asignacionAbierta: abiertas[0], esReemplazoAdministrativo: true };
  }

  return null; // ambiguo: varias abiertas, ninguna coincide por placa -> no se adivina
}

function clasificarPar(
  asignacion: FilaAsignacion,
  retorno: FilaRetorno,
  esReemplazoAdministrativo: boolean,
): ParConciliado {
  const base = { cedula: asignacion.cedula, nombre: asignacion.nombre, asignacion, retorno };

  if (!retorno.placa) {
    return {
      ...base,
      resultado: ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA,
      motivo: 'La devolución no trae placa identificable; no se puede confirmar que sea la misma unidad asignada (punto 16 del requerimiento: no se asume la identidad).',
      placaCoincide: false,
      esReemplazoAdministrativo: false,
      requiereBaja: true,
      requiereDescuento: true,
    };
  }

  const placaCoincide = asignacion.placa !== null && asignacion.placa === retorno.placa;

  if (!placaCoincide && !esReemplazoAdministrativo) {
    // Solo llega aquí si el llamador decide cerrar con placa distinta sin que sea el patrón de
    // reemplazo (hoy elegirAsignacionParaCerrar no genera esta combinación, pero se deja la
    // clasificación correcta por si el criterio de emparejamiento se amplía más adelante).
    return {
      ...base,
      resultado: ClasificacionMovimiento.DIADEMA_DIFERENTE,
      motivo: `Se devolvió la placa "${retorno.placaOriginal}" en vez de la asignada "${asignacion.placaOriginal}", sin que exista una asignación de reemplazo que lo explique.`,
      placaCoincide: false,
      esReemplazoAdministrativo: false,
      requiereBaja: true,
      requiereDescuento: true,
    };
  }

  const resultado = clasificarPorEstadoDiadema(retorno);
  const requiereConsecuencia = resultado === ClasificacionMovimiento.DANO_FISICO || resultado === ClasificacionMovimiento.PERDIDA;

  const motivo = combinarTextos(
    placaCoincide
      ? 'Devolución con la misma placa asignada.'
      : `Reemplazo administrativo (CAMBIO DE DIADEMA): se devolvió "${retorno.placaOriginal}" mientras esta era la única asignación abierta de la persona; se trata como cierre normal de "${asignacion.placaOriginal}", no como diadema diferente.`,
    retorno.observacion,
  )!;

  return {
    ...base,
    resultado,
    motivo,
    placaCoincide,
    esReemplazoAdministrativo: !placaCoincide,
    requiereBaja: requiereConsecuencia,
    requiereDescuento: requiereConsecuencia,
  };
}

/**
 * Reutiliza ClasificarObservacionService (misma regla que usa RevisarDescuentosService en
 * producción) en vez de duplicar las listas de palabras clave de daño/desgaste/pérdida.
 */
function clasificarPorEstadoDiadema(retorno: FilaRetorno): ClasificacionMovimiento {
  const texto = (retorno.estadoDiademaTexto ?? '').toUpperCase().trim();
  if (texto === 'SIN NOVEDAD') return clasificadorObservacion.clasificarTexto(retorno.observacion, false);
  if (texto === 'CON NOVEDAD') return clasificadorObservacion.clasificarTexto(retorno.observacion, true);
  // ESTADO DIADEMA vacío o con texto libre (error de captura real encontrado en los datos: hay
  // filas con una observación completa metida en esta columna) -> se suma como fuente de texto
  // libre, sin asumir si hubo novedad o no.
  const textoLibre = combinarTextos(retorno.estadoDiademaTexto, retorno.observacion);
  return clasificadorObservacion.clasificarTexto(textoLibre, null);
}

function detectarDuplicados<T extends FilaAsignacion | FilaRetorno>(
  filas: T[],
  clave: (f: T) => string,
  entidad: 'ASIGNACION' | 'RETORNO',
): { unicas: T[]; duplicados: DuplicadoDetectado[] } {
  const grupos = new Map<string, T[]>();
  for (const fila of filas) {
    const k = clave(fila);
    const grupo = grupos.get(k) ?? [];
    grupo.push(fila);
    grupos.set(k, grupo);
  }

  const unicas: T[] = [];
  const duplicados: DuplicadoDetectado[] = [];
  for (const grupo of grupos.values()) {
    unicas.push(grupo[0]); // se conserva la primera fila vista; el resto se reporta, no se pierde (queda en el detalle del duplicado)
    if (grupo.length > 1) {
      // Se compara solo el contenido de negocio: filaExcel/archivoOrigen/hojaOrigen son
      // metadatos de "dónde se encontró", no parte del evento — dos filas idénticas casi nunca
      // comparten posición exacta en el Excel, así que compararlas igual las marcaría siempre
      // como "posible" en vez de "confirmado".
      const primeraJson = JSON.stringify(sinMetadataDeOrigen(grupo[0]));
      const todasIdenticas = grupo.every((g) => JSON.stringify(sinMetadataDeOrigen(g)) === primeraJson);
      duplicados.push({
        tipo: todasIdenticas ? 'DUPLICADO_CONFIRMADO' : 'POSIBLE_DUPLICADO',
        entidad,
        filas: grupo,
        motivo: todasIdenticas
          ? `${grupo.length} filas idénticas (misma cédula, placa y fecha, y el resto de campos también coincide).`
          : `${grupo.length} filas con la misma cédula, placa y fecha, pero con diferencias en otros campos — requiere revisión manual antes de asumir que son la misma fila repetida.`,
      });
    }
  }
  return { unicas, duplicados };
}

function sinMetadataDeOrigen<T extends FilaAsignacion | FilaRetorno>(fila: T): Omit<T, 'filaExcel' | 'archivoOrigen' | 'hojaOrigen'> {
  const { filaExcel: _filaExcel, archivoOrigen: _archivoOrigen, hojaOrigen: _hojaOrigen, ...resto } = fila;
  return resto;
}

function fechaKey(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

function construirResumen(
  pares: ParConciliado[],
  retornosOrfanos: RetornoOrfano[],
  duplicadosAsignacion: DuplicadoDetectado[],
  duplicadosRetorno: DuplicadoDetectado[],
  anomalias: AnomaliaDetectada[],
  totalAsignaciones: number,
  totalRetornos: number,
): ResumenConciliacion {
  const conciliados: Record<string, number> = {};
  for (const par of pares) {
    conciliados[par.resultado] = (conciliados[par.resultado] ?? 0) + 1;
  }
  return {
    totalAsignaciones,
    totalRetornos,
    conciliados,
    retornosOrfanos: retornosOrfanos.length,
    duplicadosAsignacion: duplicadosAsignacion.reduce((acc, d) => acc + d.filas.length - 1, 0),
    duplicadosRetorno: duplicadosRetorno.reduce((acc, d) => acc + d.filas.length - 1, 0),
    anomalias: anomalias.length,
  };
}
