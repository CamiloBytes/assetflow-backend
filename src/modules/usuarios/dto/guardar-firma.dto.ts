import { Matches } from 'class-validator';

// Misma forma que las firmas de las actas; el contenido real (tamaño, magic bytes) lo valida
// FirmaService antes de guardar.
export class GuardarFirmaDto {
  @Matches(/^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/]+=*$/, {
    message: 'firma debe ser una imagen PNG o JPEG en base64: "data:image/png;base64,...."',
  })
  firma!: string;
}
