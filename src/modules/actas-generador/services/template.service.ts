import { Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import * as path from 'path';
import * as fs from 'fs';
import * as ExcelJS from 'exceljs';

// nest-cli copia los assets (los .xlsx no son .ts) relativos a `sourceRoot`, pero tsc compila
// este archivo bajo dist/src/... (porque también compila scripts/ y prisma/ fuera de src/, así
// que termina sin un rootDir único). El resultado: en build de producción los templates quedan
// en dist/modules/... y no en dist/src/modules/... junto al .js. Se resuelve probando las
// ubicaciones válidas conocidas (build, ts-node/dev) en vez de asumir una sola.
const CANDIDATOS_TEMPLATES_ROOT = [
  path.join(__dirname, '..', 'templates'),
  path.join(process.cwd(), 'dist', 'modules', 'actas-generador', 'templates'),
  path.join(process.cwd(), 'src', 'modules', 'actas-generador', 'templates'),
];

function resolverTemplatesRoot(): string {
  const encontrado = CANDIDATOS_TEMPLATES_ROOT.find((c) => fs.existsSync(c));
  if (!encontrado) {
    throw new InternalServerErrorException(
      `No se encontró la carpeta de plantillas de actas. Rutas probadas: ${CANDIDATOS_TEMPLATES_ROOT.join(', ')}`,
    );
  }
  return encontrado;
}

@Injectable()
export class TemplateService {
  /** Carga la plantilla oficial (.xlsx) y devuelve el workbook + la hoja del acta real. */
  async cargar(plantillaArchivo: string, hoja: string): Promise<{ workbook: ExcelJS.Workbook; worksheet: ExcelJS.Worksheet }> {
    const rutaCompleta = path.join(resolverTemplatesRoot(), plantillaArchivo);
    if (!fs.existsSync(rutaCompleta)) {
      throw new NotFoundException(`Plantilla no encontrada: ${plantillaArchivo}`);
    }

    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.readFile(rutaCompleta);
    } catch (err) {
      throw new InternalServerErrorException(`Error al leer la plantilla ${plantillaArchivo}: ${(err as Error).message}`);
    }

    const worksheet = workbook.getWorksheet(hoja);
    if (!worksheet) {
      throw new InternalServerErrorException(`La plantilla ${plantillaArchivo} no tiene la hoja "${hoja}"`);
    }

    return { workbook, worksheet };
  }

  /** Guarda el workbook ya rellenado en un archivo .xlsx temporal, para luego convertirlo a PDF. */
  async guardarTemporal(workbook: ExcelJS.Workbook, rutaTemporal: string): Promise<void> {
    try {
      await workbook.xlsx.writeFile(rutaTemporal);
    } catch (err) {
      throw new InternalServerErrorException(`Error al generar el archivo temporal de la plantilla: ${(err as Error).message}`);
    }
  }
}
