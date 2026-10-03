import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

class UnidadLoteDto {
  @IsString()
  numeroActivo: string;

  @IsOptional()
  @IsString()
  serial?: string;
}

export class CreateLoteActivosDto {
  @IsInt()
  @Type(() => Number)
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

  @Type(() => Number)
  @IsNumber()
  valorTotal: number;

  @IsInt()
  @Type(() => Number)
  idCategoriaActivo: number;

  // Todas las unidades del lote comparten el mismo tipo/referencia (marca+modelo salen de ahí).
  // Debe pertenecer a la misma idCategoriaActivo (se valida en el service).
  @IsInt()
  @Type(() => Number)
  idTipoActivo: number;

  // cada unidad conserva su propio número de activo único, aunque el lote sea uno solo
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => UnidadLoteDto)
  unidades: UnidadLoteDto[];
}
