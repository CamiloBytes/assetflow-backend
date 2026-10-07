import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString } from 'class-validator';

/**
 * Campos del formulario (multipart/form-data) que acompañan al archivo .xlsx en
 * POST /diademas/importar. El archivo en sí llega por separado (@UploadedFile()), no en el DTO.
 */
export class ImportarLoteExcelDto {
  @Type(() => Number)
  @IsInt()
  idProveedor: number;

  @IsOptional()
  @IsString()
  ordenCompra?: string;

  @IsOptional()
  @IsString()
  numeroFactura?: string;

  @IsDateString()
  fechaIngreso: string;

  @IsOptional()
  @IsDateString()
  fechaInicioGarantia?: string;

  @IsOptional()
  @IsDateString()
  fechaFinGarantia?: string;
}
