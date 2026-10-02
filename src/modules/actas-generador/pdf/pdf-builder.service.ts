import { Injectable, InternalServerErrorException } from '@nestjs/common';
import * as path from 'path';
import pdfMake from 'pdfmake';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { rutaFuente } from './recursos.util';

const DIR_FUENTES = path.dirname(rutaFuente('LiberationSansNarrow-Regular.ttf'));

/**
 * Genera el PDF de un acta directamente en código (pdfmake), sin pasar por Excel ni LibreOffice:
 * lo que antes tardaba ~20s (arrancar LibreOffice + convertir) ahora toma milisegundos, y el
 * servidor de producción ya no necesita tener LibreOffice instalado.
 *
 * Se usa "Liberation Sans Narrow" (bundleada en ./fonts, licencia GPLv2 + excepción de
 * incrustación de fuentes — ver /fonts) por ser métricamente compatible con "Arial Narrow", la
 * fuente de la plantilla oficial original.
 */
@Injectable()
export class PdfBuilderService {
  constructor() {
    pdfMake.setFonts({
      ArialNarrow: {
        normal: rutaFuente('LiberationSansNarrow-Regular.ttf'),
        bold: rutaFuente('LiberationSansNarrow-Bold.ttf'),
        italics: rutaFuente('LiberationSansNarrow-Italic.ttf'),
        bolditalics: rutaFuente('LiberationSansNarrow-BoldItalic.ttf'),
      },
    });
    // Las actas no cargan nada remoto (todas las imágenes van embebidas como data URL). El único
    // acceso a disco permitido es a los archivos de fuentes registrados arriba — pdfmake los lee
    // por ruta de archivo, no por buffer, así que la política local debe permitir esa carpeta
    // puntual y bloquear cualquier otra ruta.
    pdfMake.setUrlAccessPolicy(() => false);
    pdfMake.setLocalAccessPolicy((rutaSolicitada) => path.resolve(rutaSolicitada).startsWith(DIR_FUENTES));
  }

  async renderizarABuffer(docDefinition: TDocumentDefinitions): Promise<Buffer> {
    try {
      const documento = pdfMake.createPdf(docDefinition);
      return await documento.getBuffer();
    } catch (err) {
      throw new InternalServerErrorException(`Error generando el PDF del acta: ${(err as Error).message}`);
    }
  }
}
