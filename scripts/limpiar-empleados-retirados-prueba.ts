/**
 * Contraparte de scripts/seed-empleados-retirados-prueba.ts: borra TODO lo que ese script crea
 * (y solo eso — identificado por el prefijo QA-TEST-RET-* en Empleado.identificacion y
 * Activo.numeroActivo, más el Area "QA-TEST - Retirados"). No toca ningún dato real.
 *
 * Uso: pnpm exec ts-node scripts/limpiar-empleados-retirados-prueba.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const PREFIJO = 'QA-TEST-RET';

async function main() {
  const empleados = await prisma.empleado.findMany({ where: { identificacion: { startsWith: PREFIJO } }, select: { id: true } });
  const activos = await prisma.activo.findMany({ where: { numeroActivo: { startsWith: `${PREFIJO}-DIA-` } }, select: { id: true } });
  const idsEmpleado = empleados.map((e) => e.id);
  const idsActivo = activos.map((a) => a.id);

  console.log(`Empleados de prueba encontrados: ${idsEmpleado.length}`);
  console.log(`Activos de prueba encontrados: ${idsActivo.length}`);

  if (idsEmpleado.length === 0 && idsActivo.length === 0) {
    console.log('Nada que borrar.');
    await prisma.$disconnect();
    return;
  }

  const asignaciones = await prisma.asignacion.findMany({
    where: { OR: [{ idActivo: { in: idsActivo } }, { idEmpleado: { in: idsEmpleado } }] },
    select: { id: true },
  });
  const idsAsignacion = asignaciones.map((a) => a.id);

  const borrado = await prisma.$transaction(async (tx) => {
    const solicitudes = await tx.solicitud.deleteMany({
      where: { OR: [{ idActivo: { in: idsActivo } }, { idAsignacionOrigen: { in: idsAsignacion } }] },
    });
    const historial = await tx.historialActivo.deleteMany({ where: { idActivo: { in: idsActivo } } });
    const actas = await tx.acta.deleteMany({ where: { idAsignacion: { in: idsAsignacion } } });
    const asignacionesBorradas = await tx.asignacion.deleteMany({ where: { id: { in: idsAsignacion } } });
    const activosBorrados = await tx.activo.deleteMany({ where: { id: { in: idsActivo } } });
    const empleadosBorrados = await tx.empleado.deleteMany({ where: { id: { in: idsEmpleado } } });
    return {
      solicitudes: solicitudes.count,
      historial: historial.count,
      actas: actas.count,
      asignaciones: asignacionesBorradas.count,
      activos: activosBorrados.count,
      empleados: empleadosBorrados.count,
    };
  });
  console.log('Borrado:', borrado);

  const areaVacia = await prisma.empleado.count({ where: { area: { nombre: 'QA-TEST - Retirados' } } });
  if (areaVacia === 0) {
    const areaBorrada = await prisma.area.deleteMany({ where: { nombre: 'QA-TEST - Retirados' } });
    console.log(`Área de prueba borrada: ${areaBorrada.count}`);
  } else {
    console.log('El área "QA-TEST - Retirados" todavía tiene empleados (no debería); no se borra por seguridad.');
  }

  console.log('Limpieza completada.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
