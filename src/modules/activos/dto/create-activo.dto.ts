import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CreateActivoDto {
  @IsString()
  numeroActivo: string;

  @IsInt()
  idCategoriaActivo: number;

  @IsOptional()
  @IsInt()
  idLoteCompra?: number;

  @IsInt()
  idTipoActivo: number;

  @IsOptional()
  @IsString()
  serial?: string;

  @IsDateString()
  fechaIngreso: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  valorActivo?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  valorDescuento?: number;

  @IsOptional()
  especificacionesTecnicas?: Record<string, unknown>;
}
