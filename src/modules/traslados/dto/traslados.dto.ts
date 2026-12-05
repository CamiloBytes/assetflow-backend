import { Type } from 'class-transformer';
import { RecortarTexto, TextoObligatorio } from '../../../common/transforms/recortar-texto.transform';
import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { ArrayMinSize, ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsInt, IsObject, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { EstadoTraslado } from '@prisma/client';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';
export class MotivoTrasladoDto {
  @RecortarTexto()
  @IsString() @MinLength(3) @MaxLength(1000) motivo: string;
}

export const FORMATO_FECHA_ACTA = /^\d{4}-\d{2}-\d{2}$/;

class VigilantesTrasladoDto {
  @TextoObligatorio(150) nombreVigilante: string;
  @TextoObligatorio(150) nombreVigilanteEntrada: string;
}

export class CambiarFechaActaTrasladoDto extends VigilantesTrasladoDto {
  @Matches(FORMATO_FECHA_ACTA, { message: 'fechaActa debe tener el formato AAAA-MM-DD' })
  fechaActa: string;
}
export class ListarTrasladosDto extends PaginacionQueryDto {
  @IsOptional() @IsEnum(EstadoTraslado) estado?: EstadoTraslado;
  @IsOptional() @EnteroPositivo() @IsInt() @Min(1) idSedeOrigen?: number;
  @IsOptional() @EnteroPositivo() @IsInt() @Min(1) idSedeDestino?: number;
}

export enum PropiedadElementos { ATLANTIC = 'ATLANTIC', TERCERO = 'TERCERO' }

/** Datos del formato FA-F-22 que se piden al autorizar la SALIDA. */
export class AutorizarSalidaDto extends VigilantesTrasladoDto {
  @IsEnum(PropiedadElementos) propiedadElementos: PropiedadElementos;
  // Obligatorio solo cuando los elementos son de un tercero; si son de ATLANTIC se ignora.
  @ValidateIf(o => o.propiedadElementos === PropiedadElementos.TERCERO)
  @TextoObligatorio(150) nombreTercero?: string;
  @TextoObligatorio(500) observaciones: string;
}

export class CrearTrasladoDto extends MotivoTrasladoDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ArrayUnique() @EnteroPositivo() @IsInt({ each: true }) @Min(1, { each: true }) idsActivos: number[];
  @EnteroPositivo() @IsInt() @Min(1) idSedeDestino: number;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => AutorizarSalidaDto)
  datosSalida?: AutorizarSalidaDto;
}
