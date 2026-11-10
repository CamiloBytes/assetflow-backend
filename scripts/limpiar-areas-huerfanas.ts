/**
 * Borra las filas de `areas` que ya no referencia nadie (empleados, cargas temporales ni licencias).
 * Tras el cambio "campaña = columna Cliente", los valores viejos de [Area] (OPERACIONES, TALENTO...)
 * quedaron en la tabla sin empleados. Solo se tocan áreas con CERO referencias.
 *
 * Por defecto es DRY-RUN (solo lista). Para borrar de verdad, agregar --apply.
 * Ejecutar DESPUÉS de una sincronización completa de empleados.
 *
 * Uso: pnpm exec ts-node scripts/limpiar-areas-huerfanas.ts [--apply]
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const aplicar = process.argv.includes('--apply');

async function main() {
  const huerfanas = await prisma.area.findMany({
    where: { empleados: { none: {} }, cargasTemporales: { none: {} }, licenciasResponsables: { none: {} } },
    select: { id: true, nombre: true },
    orderBy: { nombre: 'asc' },
  });
  const total = await prisma.area.count();

  console.log(`Áreas totales: ${total} | huérfanas (0 referencias): ${huerfanas.length}`);
  huerfanas.forEach((a) => console.log(`  - [${a.id}] ${a.nombre}`));

  if (huerfanas.length === 0) {
    console.log('Nada que borrar.');
    return;
  }
  if (!aplicar) {
    console.log('\nDRY-RUN: no se borró nada. Ejecuta con --apply para borrar.');
    return;
  }

  const r = await prisma.area.deleteMany({ where: { id: { in: huerfanas.map((a) => a.id) } } });
  console.log(`\nÁreas borradas: ${r.count}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
