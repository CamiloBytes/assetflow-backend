import * as fs from 'fs';
import { rutaAsset } from './recursos.util';

let logoCacheado: string | undefined;

/** Logo de Atlantic QI como data URL, listo para registrar en `images` de pdfmake. El archivo
 * nunca cambia en caliente, así que se cachea en memoria tras la primera lectura. */
export function logoAtlanticDataUrl(): string {
  if (!logoCacheado) {
    const buffer = fs.readFileSync(rutaAsset('logo-atlantic.png'));
    logoCacheado = `data:image/png;base64,${buffer.toString('base64')}`;
  }
  return logoCacheado;
}
