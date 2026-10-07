import * as fs from 'fs';
import * as path from 'path';

// Mismo problema que TemplateService (ver services/template.service.ts): nest-cli copia los
// assets (fuentes .ttf, logo .png — no son .ts) relativos a `sourceRoot`, pero tsc compila este
// archivo bajo dist/src/... mientras otros árboles (scripts/, prisma/) se compilan fuera de
// src/, así que el build de producción termina sin un rootDir único y los assets quedan en
// dist/modules/... en vez de dist/src/modules/.... Se resuelve probando las ubicaciones válidas
// conocidas (build, ts-node/dev) en vez de asumir una sola.
function resolverCarpeta(subcarpeta: 'fonts' | 'assets'): string {
  const candidatos = [
    path.join(__dirname, subcarpeta),
    path.join(process.cwd(), 'dist', 'modules', 'actas-generador', 'pdf', subcarpeta),
    path.join(process.cwd(), 'src', 'modules', 'actas-generador', 'pdf', subcarpeta),
  ];
  const encontrada = candidatos.find((c) => fs.existsSync(c));
  if (!encontrada) {
    throw new Error(`No se encontró la carpeta "${subcarpeta}" de recursos de actas. Rutas probadas: ${candidatos.join(', ')}`);
  }
  return encontrada;
}

export function rutaFuente(nombreArchivo: string): string {
  return path.join(resolverCarpeta('fonts'), nombreArchivo);
}

export function rutaAsset(nombreArchivo: string): string {
  return path.join(resolverCarpeta('assets'), nombreArchivo);
}
