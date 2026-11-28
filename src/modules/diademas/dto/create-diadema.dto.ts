import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { TipoDispositivo } from '../../../common/constants/categorias-activo.constant';
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Min, IsEnum } from 'class-validator';

/**
 * Igual que CreateActivoDto (activos/dto/create-activo.dto.ts) pero sin idCategoriaActivo:
 * aquí siempre es CATEGORIA_DIADEMA_ID, lo fija el service, no el caller.
 */
export class CreateDiademaDto {
  /** Selector del tipo de activo gestionado: DIADEMA (por defecto) o YUBIKEY. */
  @IsOptional()
  @IsEnum(TipoDispositivo)
  tipoDispositivo?: TipoDispositivo;

  @IsString()
  numeroActivo: string;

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
