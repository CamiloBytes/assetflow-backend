import { Transform, Type } from 'class-transformer';
import { ArrayMinSize, ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { EstadoTraslado } from '@prisma/client';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';
export class MotivoTrasladoDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(3) @MaxLength(1000) motivo: string;
}
export class CrearTrasladoDto extends MotivoTrasladoDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ArrayUnique() @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) idsActivos: number[];
  @Type(() => Number) @IsInt() @Min(1) idSedeDestino: number;
}
export class ListarTrasladosDto extends PaginacionQueryDto {
  @IsOptional() @IsEnum(EstadoTraslado) estado?: EstadoTraslado;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) idSedeOrigen?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) idSedeDestino?: number;
}

const recortar = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
// Cadena vacía = "sin dato": las observaciones y el tercero opcionales no se guardan como "".
const recortarOVacio = ({ value }: { value: unknown }) => typeof value === 'string' ? (value.trim() || undefined) : value;

export enum PropiedadElementos { ATLANTIC = 'ATLANTIC', TERCERO = 'TERCERO' }

/** Datos del formato FA-F-22 que se piden al autorizar la SALIDA. */
export class AutorizarSalidaDto {
  @Transform(recortar) @IsString() @IsNotEmpty() @MaxLength(150) nombreVigilante: string;
  // Vigilante de la sede destino, previsto desde ya para poder imprimir el acta de entrada junto con la de salida.
  @Transform(recortar) @IsString() @IsNotEmpty() @MaxLength(150) nombreVigilanteEntrada: string;
  @IsEnum(PropiedadElementos) propiedadElementos: PropiedadElementos;
  // Obligatorio solo cuando los elementos son de un tercero; si son de ATLANTIC no se admite.
  @ValidateIf(o => o.propiedadElementos === PropiedadElementos.TERCERO)
  @Transform(recortar) @IsString() @IsNotEmpty() @MaxLength(150) nombreTercero?: string;
  @Transform(recortar) @IsString() @IsNotEmpty() @MaxLength(500) observaciones: string;
}
