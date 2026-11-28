import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CreateActivoDto {
  @IsString()
  numeroActivo: string;

  @IsInt()
  @EnteroPositivo()
  idCategoriaActivo: number;

  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  idLoteCompra?: number;

  @IsInt()
  @EnteroPositivo()
  idTipoActivo: number;

  // Sede donde queda el activo (id de GET /sedes: 77-1, 77-2 o TOBERIN). Se elige de la lista.
  @IsInt()
  @Min(1)
  @EnteroPositivo()
  idSede: number;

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
