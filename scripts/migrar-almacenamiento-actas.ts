/**
 * Migración del almacenamiento de actas/firmas al esquema de producción:
 *
 *   ANTES: ruta ABSOLUTA en BD  ->  /ruta/vieja/ACTAS/DIADEMAS/ASIGNACIONES/ACTA_..._JUAN_PEREZ.pdf
 *   AHORA: ruta RELATIVA en BD  ->  actas/2026/09/ACTA-ASIGNACION-DIADEMA-772-170926-1234-20260917-ab12cd34.pdf
 *
 * Qué hace:
 *  1. Recorre ActaDocumento.
 *  2. Mueve físicamente cada PDF/firma a <ACTAS_STORAGE_PATH>/actas|firmas/AAAA/MM/.
 *  3. Renombra según la convención vigente (sin el nombre del empleado, con sufijo único).
 *  4. Actualiza la BD con la ruta RELATIVA + tamaño + mime type.
 *
 * Es idempotente: las filas que ya tienen ruta relativa se omiten. Si el archivo de origen ya no
 * existe, deja la fila como está y lo reporta (no borra nada, no inventa datos).
 *
 * Uso: pnpm exec ts-node scripts/migrar-almacenamiento-actas.ts [--dry-run]
 */
import * as path from 'path';
import * as fs from 'fs/promises';
import { PrismaClient } from '@prisma/client';
import { construirNombreActa, construirNombreFirma } from '../src/modules/actas-generador/services/nombre-archivo.util';

const prisma = new PrismaClient();
const DRY_RUN = process.argv.includes('--dry-run');

function raizAlmacenamiento(): string {
  const configurada = process.env.ACTAS_STORAGE_PATH;
  if (configurada && configurada.trim()) return path.resolve(configurada.trim());
  return path.resolve(process.cwd(), 'storage');
}

function subcarpetaPorFecha(fecha: Date): string {
  return path.posix.join(`${fecha.getUTCFullYear()}`, `${fecha.getUTCMonth() + 1}`.padStart(2, '0'));
}

async function existe(ruta: string): Promise<boolean> {
  return fs
    .access(ruta)
    .then(() => true)
    .catch(() => false);
}

async function moverArchivo(origenAbsoluto: string, destinoRelativo: string, raiz: string): Promise<number | null> {
  const destinoAbsoluto = path.resolve(raiz, destinoRelativo);
  if (DRY_RUN) return null;
  await fs.mkdir(path.dirname(destinoAbsoluto), { recursive: true });
  await fs.copyFile(origenAbsoluto, destinoAbsoluto);
  await fs.rm(origenAbsoluto, { force: true });
  const stat = await fs.stat(destinoAbsoluto);
  return stat.size;
}

async function main() {
  const raiz = raizAlmacenamiento();
  console.log(`Raíz de almacenamiento destino: ${raiz}${DRY_RUN ? '  (DRY RUN, no se modifica nada)' : ''}\n`);

  const documentos = await prisma.actaDocumento.findMany({ orderBy: { id: 'asc' } });
  let migrados = 0;
  let omitidos = 0;
  const sinArchivo: string[] = [];

  for (const doc of documentos) {
    // Actas sin archivo todavía (estado PROCESANDO/ERROR del flujo asíncrono): nada que migrar.
    if (!doc.rutaArchivo || !path.isAbsolute(doc.rutaArchivo)) {
      omitidos++;
      continue;
    }

    if (!(await existe(doc.rutaArchivo))) {
      sinArchivo.push(`acta id=${doc.id} -> ${doc.rutaArchivo}`);
      continue;
    }

    const nombreActa = construirNombreActa({
      tipoActivo: doc.tipoActivo,
      tipoOperacion: doc.tipoOperacion,
      consecutivo: doc.consecutivo,
      fecha: doc.fecha,
      version: doc.version,
    });
    const rutaRelativaActa = path.posix.join('actas', subcarpetaPorFecha(doc.fecha), nombreActa);
    const tamano = await moverArchivo(doc.rutaArchivo, rutaRelativaActa, raiz);

    const datos: Record<string, unknown> = {
      nombreArchivo: nombreActa,
      rutaArchivo: rutaRelativaActa,
      archivoMimeType: 'application/pdf',
      archivoTamanoBytes: tamano,
    };

    for (const [campo, quien] of [
      ['rutaFirmaQuienEntrega', 'ENTREGA'],
      ['rutaFirmaQuienRecibe', 'RECIBE'],
    ] as const) {
      const origen = doc[campo];
      if (!origen || !path.isAbsolute(origen)) continue;
      if (!(await existe(origen))) {
        sinArchivo.push(`firma ${quien} de acta id=${doc.id} -> ${origen}`);
        continue;
      }
      const extension = path.extname(origen).replace('.', '') || 'png';
      const nombreFirma = construirNombreFirma({ quien, consecutivo: doc.consecutivo, fecha: doc.fecha, version: doc.version, extension });
      const rutaRelativaFirma = path.posix.join('firmas', quien === 'ENTREGA' ? 'entrega' : 'recibe', subcarpetaPorFecha(doc.fecha), nombreFirma);
      await moverArchivo(origen, rutaRelativaFirma, raiz);
      datos[campo] = rutaRelativaFirma;
    }

    if (!DRY_RUN) {
      await prisma.actaDocumento.update({ where: { id: doc.id }, data: datos });
    }
    console.log(`  acta id=${doc.id}: ${rutaRelativaActa}`);
    migrados++;
  }

  console.log(`\nActas migradas: ${migrados} | ya estaban en formato relativo: ${omitidos}`);
  if (sinArchivo.length) {
    console.warn(`\n⚠ ${sinArchivo.length} archivo(s) referenciados en BD que no existen en disco (la fila se dejó intacta):`);
    for (const s of sinArchivo) console.warn(`   - ${s}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
