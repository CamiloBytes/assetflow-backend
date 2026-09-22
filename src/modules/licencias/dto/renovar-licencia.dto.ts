import { Type } from 'class-transformer';
import { IsDateString, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class RenovarLicenciaDto {
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  costoRenovacion!: number;

  @IsDateString()
  fechaVencimientoNueva!: string;

  @IsOptional()
  @IsString()
  observaciones?: string;
}
