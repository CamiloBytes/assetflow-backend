import { BadRequestException } from '@nestjs/common';

/**
 * Opciones de multer para subir la imagen de una firma (campo "archivo").
 *
 * - Sin `storage` multer usa memoria: el archivo NUNCA toca el disco con el nombre del cliente,
 *   por lo que un `originalname` tipo "../../etc/x.png" no puede escribir fuera de nada. Aun así
 *   ese nombre no se usa en ningún momento: el servidor genera la ruta (StorageService).
 * - Se limita tamaño, número de archivos y de campos antes de leer todo el cuerpo.
 * - El fileFilter es solo un rechazo temprano; la validación real (bytes mágicos PNG/JPEG,
 *   tamaño) la hace FirmaService.validarArchivo.
 */
export const OPCIONES_SUBIDA_FIRMA = {
  limits: { fileSize: 3 * 1024 * 1024, files: 1, fields: 5, parts: 6, fieldNameSize: 50 },
  fileFilter: (_req: unknown, file: { mimetype: string }, callback: (error: Error | null, aceptar: boolean) => void) => {
    if (file.mimetype !== 'image/png' && file.mimetype !== 'image/jpeg') {
      callback(new BadRequestException('La firma debe ser una imagen PNG o JPEG.'), false);
      return;
    }
    callback(null, true);
  },
};
