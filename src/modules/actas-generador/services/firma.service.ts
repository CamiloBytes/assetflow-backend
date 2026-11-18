import { BadRequestException, Injectable } from '@nestjs/common';

const TAMANO_MAXIMO_BYTES = 3 * 1024 * 1024; // 3MB: de sobra para una firma de canvas

export interface FirmaDecodificada {
  buffer: Buffer;
  extension: 'png' | 'jpg';
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

/**
 * Decodifica y valida una firma recibida como data URL base64 ("data:image/png;base64,...").
 * El DTO ya valida la FORMA con una regex; este servicio valida el CONTENIDO real: que decodifique
 * a bytes válidos, que no exceda un tamaño razonable, y que los primeros bytes correspondan
 * realmente a PNG/JPEG (evita que alguien mande cualquier binario etiquetado como imagen).
 */
@Injectable()
export class FirmaService {
  decodificar(dataUrl: string, nombreCampo: string): FirmaDecodificada {
    const match = dataUrl.match(/^data:image\/(png|jpe?g);base64,(.+)$/);
    if (!match) {
      throw new BadRequestException(`${nombreCampo}: formato de imagen no permitido (solo PNG o JPEG en base64).`);
    }

    const [, tipoDeclarado, base64] = match;

    let buffer: Buffer;
    try {
      buffer = Buffer.from(base64, 'base64');
    } catch {
      throw new BadRequestException(`${nombreCampo}: la firma no es un base64 válido.`);
    }

    return this.validarBytes(buffer, nombreCampo, tipoDeclarado === 'png' ? 'png' : 'jpg');
  }

  /**
   * Valida una firma recibida como ARCHIVO (multipart). Se ignora por completo el nombre y el
   * mimetype que declara el cliente (no prueban nada): ni el nombre original se usa para guardar
   * (los nombres los genera el servidor, ver nombre-archivo.util.ts / StorageService), ni su
   * extensión decide el tipo. El tipo sale únicamente de los bytes reales del archivo.
   */
  validarArchivo(buffer: Buffer, nombreCampo: string): FirmaDecodificada {
    return this.validarBytes(buffer, nombreCampo);
  }

  private validarBytes(buffer: Buffer, nombreCampo: string, tipoDeclarado?: 'png' | 'jpg'): FirmaDecodificada {
    if (buffer.length === 0) {
      throw new BadRequestException(`${nombreCampo}: la firma está vacía.`);
    }
    if (buffer.length > TAMANO_MAXIMO_BYTES) {
      throw new BadRequestException(
        `${nombreCampo}: la imagen pesa demasiado (${Math.round(buffer.length / 1024)}KB, máximo ${TAMANO_MAXIMO_BYTES / 1024}KB).`,
      );
    }

    const esPng = buffer.subarray(0, 4).equals(PNG_MAGIC);
    const esJpeg = buffer.subarray(0, 3).equals(JPEG_MAGIC);
    if (!esPng && !esJpeg) {
      throw new BadRequestException(
        `${nombreCampo}: el contenido de la imagen no corresponde a un PNG/JPEG válido (encabezado de archivo no reconocido).`,
      );
    }
    // El tipo declarado (data URL) debe coincidir con lo que realmente es el archivo.
    if (tipoDeclarado && ((tipoDeclarado === 'png' && !esPng) || (tipoDeclarado !== 'png' && !esJpeg))) {
      throw new BadRequestException(`${nombreCampo}: el tipo declarado (${tipoDeclarado}) no coincide con el contenido real de la imagen.`);
    }

    return { buffer, extension: esPng ? 'png' : 'jpg' };
  }
}
