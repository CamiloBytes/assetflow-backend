import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

/**
 * Campos del formulario (multipart/form-data) que acompañan al archivo Excel en
 * POST /dispositivos/carga-historica. El archivo llega por separado (@UploadedFile()).
 */
export class IniciarCargaHistoricaDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  lote?: number;
}
