import { TipoDispositivo } from '../../../common/constants/categorias-activo.constant';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
  IsEnum,
} from 'class-validator';

class UnidadLoteDiademaDto {
  @IsString()
  numeroActivo: string;

  @IsOptional()
  @IsString()
  serial?: string;
}

/** Igual que CreateLoteActivosDto (activos/dto/create-lote-activos.dto.ts), sin idCategoriaActivo. */
export class CreateLoteDiademasDto {
  /** Selector del tipo de activo gestionado: DIADEMA (por defecto) o YUBIKEY. */
  @IsOptional()
  @IsEnum(TipoDispositivo)
  tipoDispositivo?: TipoDispositivo;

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
  idTipoActivo: number;

  // Sede donde quedan los activos (id de GET /sedes: 77-1, 77-2 o TOBERIN). Se elige de la lista.
  @IsInt()
  @Min(1)
  @Type(() => Number)
  idSede: number;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => UnidadLoteDiademaDto)
  unidades: UnidadLoteDiademaDto[];
}
