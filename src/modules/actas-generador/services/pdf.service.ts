import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs/promises';
import { randomUUID } from 'crypto';

const execFileAsync = promisify(execFile);

/**
 * Convierte un .xlsx (ya rellenado, con la plantilla oficial) a PDF usando LibreOffice headless.
 * Se prefiere este camino (en vez de generar el PDF "a mano") porque respeta exactamente el
 * print area, márgenes, escala, orientación y saltos de página definidos en la plantilla Excel.
 */
@Injectable()
export class PdfService {
  private readonly logger = new Logger(PdfService.name);

  async convertirAPdf(rutaXlsx: string, directorioSalida: string): Promise<string> {
    // Perfil de usuario único por conversión (evita que invocaciones concurrentes de
    // LibreOffice headless se bloqueen entre sí al compartir perfil). Se crea DENTRO de
    // directorioSalida (no en el tmp del SO): el LibreOffice empaquetado como snap en esta
    // máquina solo puede leer/escribir dentro del árbol del home del usuario, no en /tmp.
    const perfilTemporal = path.join(directorioSalida, `lo-profile-${randomUUID()}`);

    try {
      await execFileAsync('libreoffice', [
        '--headless',
        '--norestore',
        `-env:UserInstallation=file://${perfilTemporal}`,
        '--convert-to',
        'pdf',
        '--outdir',
        directorioSalida,
        rutaXlsx,
      ], { timeout: 60_000 });
    } catch (err) {
      this.logger.error(`Error al convertir a PDF: ${(err as Error).message}`);
      throw new InternalServerErrorException('No se pudo convertir el acta a PDF (LibreOffice).');
    } finally {
      await fs.rm(perfilTemporal, { recursive: true, force: true }).catch(() => undefined);
    }

    const nombreBase = path.basename(rutaXlsx, path.extname(rutaXlsx));
    const rutaPdf = path.join(directorioSalida, `${nombreBase}.pdf`);
    try {
      await fs.access(rutaPdf);
    } catch {
      throw new InternalServerErrorException('LibreOffice no generó el PDF esperado.');
    }
    return rutaPdf;
  }
}
