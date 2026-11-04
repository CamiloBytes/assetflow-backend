/**
 * Carga histórica de diademas desde uno o varios libros Excel ("Formato asignacion y retorno",
 * hojas ASIGNACION + RETORNO, una o varias sedes), con conciliación real entre asignaciones y
 * devoluciones.
 *
 * Toda la lógica de negocio vive AHORA en
 * src/modules/diademas/carga-historica/carga-historica-diademas.service.ts, que es el MISMO
 * servicio que ejecuta el endpoint HTTP POST /dispositivos/carga-historica. Este script es solo un
 * wrapper delgado: lee los archivos de disco y, en modo real, delega en ese servicio. Así el CLI
 * y la API aplican exactamente las mismas reglas (ver motor.ts para el detalle de conciliación).
 *
 * Todos los libros que se pasen se concilian GLOBALMENTE juntos (nunca archivo por archivo por
 * separado): el análisis real de los datos confirmó que hay cédulas y placas que aparecen en más
 * de un archivo/sede, así que aislar la conciliación por archivo perdería esos cruces.
 *
 * Regla de lote: el lote se identifica SOLO por número; "--lote=1" deja TODAS las unidades del
 * archivo en el LoteCarga #1 sin importar la sede de cada fila, con el proveedor "CARGA HISTÓRICA".
 *
 * Modo dry-run (no toca la base de datos, solo lee los Excel y escribe el reporte):
 *   pnpm run import:historico-diademas:dry-run -- "archivo1.xlsm" ["archivo2.xlsm" ...]
 *
 * Carga real (idempotente — correr dos veces con los mismos archivos no duplica):
 *   pnpm run import:historico-diademas -- "archivo1.xlsm" ["archivo2.xlsm" ...] [--lote=1]
 */
import * as path from 'path';
import { RolNombre } from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { CargaHistoricaDiademasService } from '../src/modules/diademas/carga-historica/carga-historica-diademas.service';
import { leerLibros } from './lib/conciliacion-diademas/lector-excel';
import { conciliar } from './lib/conciliacion-diademas/motor';
import { escribirReporteDetallado, imprimirResumenConsola } from './lib/conciliacion-diademas/reporte';

const ADMIN_IT_EMAIL = 'administrador.it@aqiassesflow.local';
const ADMIN_IT_NOMBRE = 'Administrador IT';

function parsearArgs(argv: string[]): { dryRun: boolean; numeroLote: number; rutas: string[] } {
  let dryRun = false;
  let numeroLote = 1;
  const rutas: string[] = [];
  for (const arg of argv) {
    if (arg === '--') continue; // separador de pnpm/npm entre el script y sus argumentos
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    const matchLote = arg.match(/^--lote=(\d+)$/);
    if (matchLote) {
      numeroLote = parseInt(matchLote[1], 10);
      continue;
    }
    rutas.push(arg);
  }
  return { dryRun, numeroLote, rutas };
}

/** Usuario técnico fijo usado por el CLI para el historial (el endpoint usa el usuario del JWT). */
async function resolverUsuarioAdminIT(prisma: PrismaService): Promise<number> {
  const rol = await prisma.rol.findUniqueOrThrow({ where: { nombre: RolNombre.ADMIN_ACTIVOS_TI } });
  const usuario = await prisma.usuarioSistema.upsert({
    where: { email: ADMIN_IT_EMAIL },
    update: {},
    create: {
      email: ADMIN_IT_EMAIL,
      nombre: ADMIN_IT_NOMBRE,
      passwordHash: 'CLI_NO_LOGIN',
      idRol: rol.id,
    },
  });
  return usuario.id;
}

async function main() {
  const { dryRun, numeroLote, rutas } = parsearArgs(process.argv.slice(2));
  if (rutas.length === 0) {
    console.error(
      'Uso: pnpm run import:historico-diademas[:dry-run] -- "archivo1.xlsm" ["archivo2.xlsm" ...] [--lote=1]',
    );
    process.exit(1);
  }

  console.log(`Leyendo ${rutas.length} archivo(s): ${rutas.map((r) => path.basename(r)).join(', ')}`);
  const lectura = leerLibros(rutas);
  const resultado = conciliar(lectura.asignaciones, lectura.retornos);
  imprimirResumenConsola(lectura, resultado);

  const directorioReportes = path.join(process.cwd(), 'reportes', 'diademas');
  const rutasReporte = escribirReporteDetallado(directorioReportes, lectura, resultado);
  console.log('Reporte detallado escrito en:');
  Object.values(rutasReporte).forEach((r) => console.log(`  ${r}`));

  if (dryRun) {
    console.log('\nModo dry-run: no se modificó la base de datos. Revisa el reporte antes de correr la carga real.');
    return;
  }

  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const servicio = new CargaHistoricaDiademasService(prisma);
    const usuarioId = await resolverUsuarioAdminIT(prisma);
    const { resumen } = await servicio.importarDesdeRutas(rutas, numeroLote, usuarioId);

    console.log(
      `\nAsignaciones: ${resumen.creadas} creadas, ${resumen.yaExistian} ya existían (rerun idempotente), ${resumen.erroresPorFila} con error (ver log).`,
    );
    console.log(`Devoluciones aplicadas: ${resumen.devoluciones}.`);
    console.log('\n===== VALIDACIÓN DE RESULTADOS =====');
    console.log('Total diademas:', resumen.activosTotales);
    console.log('Por estado:', resumen.activosPorEstado);
    console.log('=====================================\n');
    console.log('Importación completada.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
