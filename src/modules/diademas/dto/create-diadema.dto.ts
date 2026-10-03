import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

/**
 * Igual que CreateActivoDto (activos/dto/create-activo.dto.ts) pero sin idCategoriaActivo:
 * aquí siempre es CATEGORIA_DIADEMA_ID, lo fija el service, no el caller.
 */
export class CreateDiademaDto {
  @IsString()
  numeroActivo: string;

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
