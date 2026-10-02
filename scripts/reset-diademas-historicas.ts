/**
 * Limpieza completa de la carga histórica de diademas para poder recargarla desde cero con el
 * normalizador de placa corregido (ver normalizadores.ts: antes "1528-40131", "1528'40131" y
 * "152840131" quedaban como TRES Activo distintos porque numeroActivo se guardaba con el texto
 * crudo del Excel; ahora se guarda siempre en formato canónico "1528-XXXXX").
 *
 * Pasos:
 * 1. Borra Acta/HistorialActivo(histórico)/Asignacion con origenHistorico=true (igual que antes).
 * 2. Para cada Activo creado por la carga histórica (idLoteCarga != null):
 *    - Si NO tiene ninguna referencia viva (asignación no histórica, solicitud, replaqueteo,
 *      historial no histórico) -> se borra por completo (va a recrearse limpio en la recarga).
 *    - Si SÍ tiene una referencia viva (ej. una prueba de Postman sobre esa unidad) -> se
 *      conserva la fila (mismo id, no se pierde la referencia) pero se renombra numeroActivo a
 *      su forma canónica, para que la recarga la reconozca como la misma unidad en vez de crear
 *      un duplicado.
 *
 * NUNCA toca activos sin idLoteCarga (dados de alta manualmente o por pruebas, ej. QA-TEST-*),
 * ni Solicitud/ReplaqueteoActivo/Empleado/TipoActivo/LoteCarga/CategoriaActivo.
 *
 * Uso: pnpm exec ts-node scripts/reset-diademas-historicas.ts
 */
import { EstadoActivo, PrismaClient } from '@prisma/client';
import { normalizarPlaca } from './lib/conciliacion-diademas/normalizadores';

const prisma = new PrismaClient();
const CATEGORIA_DIADEMA_ID = 1;

async function main() {
  const estadoDisponible = await prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });

  const activosHistoricos = await prisma.activo.findMany({
    where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, idLoteCarga: { not: null } },
    select: { id: true, numeroActivo: true },
  });
  const idsActivos = activosHistoricos.map((a) => a.id);
  console.log(`Activos creados por la carga histórica: ${idsActivos.length}`);

  const asignacionesHistoricas = await prisma.asignacion.findMany({
    where: { origenHistorico: true, activo: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } },
    select: { id: true },
  });
  const idsAsignaciones = asignacionesHistoricas.map((a) => a.id);
  console.log(`Asignaciones históricas a borrar: ${idsAsignaciones.length}`);

  const pasoUno = await prisma.$transaction(async (tx) => {
    const actas = await tx.acta.deleteMany({ where: { idAsignacion: { in: idsAsignaciones } } });
    const historial = await tx.historialActivo.deleteMany({
      where: { idActivo: { in: idsActivos }, accion: { in: ['INGRESO', 'ASIGNACION_HISTORICA', 'DEVOLUCION_HISTORICA'] } },
    });
    const asignaciones = await tx.asignacion.deleteMany({ where: { id: { in: idsAsignaciones } } });
    return { actas: actas.count, historial: historial.count, asignaciones: asignaciones.count };
  });
  console.log('Paso 1 (borrado de movimientos históricos):', pasoUno);

  // --- Paso 2: qué Activo históricos siguen teniendo alguna referencia viva ---
  const [asigVivas, solicitudes, replaqueteos, historialVivo] = await Promise.all([
    prisma.asignacion.findMany({
      where: { OR: [{ idActivo: { in: idsActivos } }, { idActivoRecibido: { in: idsActivos } }] },
      select: { idActivo: true, idActivoRecibido: true },
    }),
    prisma.solicitud.findMany({ where: { idActivo: { in: idsActivos } }, select: { idActivo: true } }),
    prisma.replaqueteoActivo.findMany({
      where: { OR: [{ idActivoAnterior: { in: idsActivos } }, { idActivoNuevo: { in: idsActivos } }] },
      select: { idActivoAnterior: true, idActivoNuevo: true },
    }),
    prisma.historialActivo.findMany({ where: { idActivo: { in: idsActivos } }, select: { idActivo: true } }),
  ]);

  const idsConReferenciaViva = new Set<number>();
  for (const a of asigVivas) {
    idsConReferenciaViva.add(a.idActivo);
    if (a.idActivoRecibido) idsConReferenciaViva.add(a.idActivoRecibido);
  }
  for (const s of solicitudes) idsConReferenciaViva.add(s.idActivo);
  for (const r of replaqueteos) {
    idsConReferenciaViva.add(r.idActivoAnterior);
    idsConReferenciaViva.add(r.idActivoNuevo);
  }
  for (const h of historialVivo) idsConReferenciaViva.add(h.idActivo);

  const aBorrar = activosHistoricos.filter((a) => !idsConReferenciaViva.has(a.id));
  const aConservar = activosHistoricos.filter((a) => idsConReferenciaViva.has(a.id));
  console.log(`Activos históricos sin referencias vivas (se borran): ${aBorrar.length}`);
  console.log(`Activos históricos con referencias vivas (se conservan, solo se renombran/resetean): ${aConservar.length}`);
  if (aConservar.length) {
    console.log('  IDs con referencia viva:', aConservar.map((a) => `${a.id}(${a.numeroActivo})`).join(', '));
  }

  const borrado = await prisma.activo.deleteMany({ where: { id: { in: aBorrar.map((a) => a.id) } } });
  console.log(`Activos históricos borrados: ${borrado.count}`);

  let renombrados = 0;
  const conflictos: string[] = [];
  for (const activo of aConservar) {
    const canonico = normalizarPlaca(activo.numeroActivo);
    if (!canonico || canonico === activo.numeroActivo) continue;

    const yaExiste = await prisma.activo.findUnique({ where: { numeroActivo: canonico } });
    if (yaExiste && yaExiste.id !== activo.id) {
      conflictos.push(`Activo #${activo.id} ("${activo.numeroActivo}") debería renombrarse a "${canonico}" pero esa placa ya la tiene el Activo #${yaExiste.id} — revisar manualmente.`);
      continue;
    }

    await prisma.activo.update({ where: { id: activo.id }, data: { numeroActivo: canonico, idEstado: estadoDisponible.id } });
    renombrados++;
  }
  console.log(`Activos con referencia viva renombrados a su forma canónica: ${renombrados}`);
  if (conflictos.length) {
    console.warn('⚠ Conflictos que requieren revisión manual (no se tocaron):');
    conflictos.forEach((c) => console.warn(`  ${c}`));
  }

  // El resto de los conservados (ya estaban en forma canónica) también se resetea a DISPONIBLE
  // para no quedar atascados en DADO_DE_BAJA por una clasificación vieja incorrecta.
  const idsConservadosSinRenombrar = aConservar
    .filter((a) => normalizarPlaca(a.numeroActivo) === a.numeroActivo)
    .map((a) => a.id);
  if (idsConservadosSinRenombrar.length) {
    await prisma.activo.updateMany({ where: { id: { in: idsConservadosSinRenombrar } }, data: { idEstado: estadoDisponible.id } });
  }

  // --- Verificación ---
  const asigNoHistoricasRestantes = await prisma.asignacion.count({ where: { origenHistorico: false, activo: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } } });
  const activosSinLoteRestantes = await prisma.activo.count({ where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, idLoteCarga: null } });
  const solicitudesRestantes = await prisma.solicitud.count({ where: { activo: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } } });
  const replaqueteosRestantes = await prisma.replaqueteoActivo.count({ where: { activoAnterior: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } } });
  console.log('Verificación de lo que debía quedar intacto:', {
    asignacionesNoHistoricas: asigNoHistoricasRestantes,
    activosSinLote: activosSinLoteRestantes,
    solicitudes: solicitudesRestantes,
    replaqueteos: replaqueteosRestantes,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
