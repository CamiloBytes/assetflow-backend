/**
 * Backfill puntual: asignaciones históricas de diademas cargadas por una versión anterior de
 * import-historico-diademas.ts (antes de que existiera el motor de conciliación real) quedaron
 * con fechaDevolucion aplicada pero sin clasificacionObservacion/placaCoincide/idActivoRecibido/
 * diademaFuncional (columnas del ciclo de vida de devoluciones que ese script viejo no conocía).
 *
 * Esas filas son SIEMPRE casos de coincidencia exacta de placa: la versión anterior solo cerraba
 * una devolución cuando `numeroActivo` de la placa devuelta coincidía exactamente con el activo
 * asignado (ver git history de este archivo) — nunca manejó "diadema diferente", así que si
 * fechaDevolucion quedó puesta, placaCoincide es true por construcción.
 *
 * Solo ADITIVO: no toca fechaAsignacion/fechaDevolucion/idActivo/idEmpleado/observaciones ni el
 * estado del Activo (ese ya lo fijó correctamente el script viejo a partir de estadoDevolucion).
 * Reutiliza ClasificarObservacionService, la misma regla de negocio que usa RevisarDescuentosService
 * y el motor nuevo, para no duplicar las listas de palabras clave.
 *
 * Uso: pnpm exec ts-node scripts/backfill-clasificacion-diademas-legado.ts [--dry-run]
 */
import { EstadoDevolucion, PrismaClient } from '@prisma/client';
import { ClasificarObservacionService } from '../src/modules/empleados/integrations/clasificar-observacion.service';

const prisma = new PrismaClient();
const clasificador = new ClasificarObservacionService();

async function main() {
  const dryRun = process.argv.includes('--dry-run');

  const pendientes = await prisma.asignacion.findMany({
    where: { origenHistorico: true, fechaDevolucion: { not: null }, clasificacionObservacion: null },
    select: { id: true, idActivo: true, estadoDevolucion: true, observacionesDevolucion: true },
  });

  console.log(`Encontradas ${pendientes.length} asignaciones históricas sin clasificar.`);
  if (dryRun) {
    const conteo: Record<string, number> = {};
    for (const a of pendientes) {
      const huboNovedad = a.estadoDevolucion === EstadoDevolucion.SIN_NOVEDAD ? false : a.estadoDevolucion === EstadoDevolucion.CON_NOVEDAD ? true : null;
      const clasificacion = clasificador.clasificarTexto(a.observacionesDevolucion, huboNovedad);
      conteo[clasificacion] = (conteo[clasificacion] ?? 0) + 1;
    }
    console.log('Se clasificarían así (dry-run, no se modificó nada):', conteo);
    return;
  }

  let actualizadas = 0;
  for (const a of pendientes) {
    const huboNovedad = a.estadoDevolucion === EstadoDevolucion.SIN_NOVEDAD ? false : a.estadoDevolucion === EstadoDevolucion.CON_NOVEDAD ? true : null;
    const clasificacion = clasificador.clasificarTexto(a.observacionesDevolucion, huboNovedad);

    await prisma.asignacion.update({
      where: { id: a.id },
      data: {
        clasificacionObservacion: clasificacion,
        placaCoincide: true, // por construcción: el script viejo solo cerraba por coincidencia exacta de placa
        idActivoRecibido: a.idActivo, // misma unidad (ver comentario en schema.prisma sobre idActivoRecibido)
        diademaFuncional: huboNovedad === null ? undefined : !huboNovedad,
      },
    });
    actualizadas++;
  }

  console.log(`Backfill completado: ${actualizadas} asignaciones actualizadas.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
