import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CreateActivoDto {
  @IsString()
  numeroActivo: string;

  @IsInt()
  @Type(() => Number)
  idCategoriaActivo: number;

  @IsOptional()
  @IsInt()
  @Type(() => Number)
  idLoteCompra?: number;

  @IsInt()
  @Type(() => Number)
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
