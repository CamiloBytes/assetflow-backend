import { BadRequestException } from '@nestjs/common';
import * as path from 'node:path';

/**
 * Resuelve una ruta de libro Excel de forma contenida dentro de una raíz del servidor.
 *
 * El `filePath` de los endpoints de importación viene del cuerpo de la petición, así que
 * tratarlo como relativo sin más permite leer cualquier archivo legible por el proceso
 * (`/etc/passwd`, `../../.env`). Esta función aplica el mismo criterio que
 * `StorageService.resolverRutaAbsoluta`, más dos restricciones adicionales para el caso
 * de carga manual:
 *
 * - se rechazan rutas absolutas y rutas con segmentos `..` antes de resolver, para que el
 *   error sea explícito en lugar de depender del resultado de la comparación;
 * - se exige extensión `.xlsx`, que es lo único que el resto del flujo sabe parsear.
 */
export function resolverRutaExcelConfinada(rutaCliente: string, raiz: string): string {
  const ruta = rutaCliente?.trim();
  if (!ruta) {
    throw new BadRequestException('Debes indicar la ruta del archivo Excel dentro de la carpeta de importaciones.');
  }

  if (path.isAbsolute(ruta) || /^[A-Za-z]:[\\/]/.test(ruta)) {
    throw new BadRequestException(
      'La ruta del archivo debe ser relativa a la carpeta de importaciones configurada en IMPORTES_XLSX_PATH.',
    );
  }

  if (ruta.split(/[\\/]/).includes('..')) {
    throw new BadRequestException('La ruta del archivo no puede contener segmentos "..".');
  }

  if (path.extname(ruta).toLowerCase() !== '.xlsx') {
    throw new BadRequestException('El archivo debe tener extensión .xlsx.');
  }

  const raizAbsoluta = path.resolve(raiz);
  const absoluta = path.resolve(raizAbsoluta, ruta);
  if (absoluta !== raizAbsoluta && !absoluta.startsWith(raizAbsoluta + path.sep)) {
    throw new BadRequestException('La ruta del archivo sale de la carpeta de importaciones configurada.');
  }

  return absoluta;
}