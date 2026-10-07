import { Transform, Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { ResultadoItemChecklist, TipoItemChecklistSede } from '@prisma/client';

/**
 * Apertura de una verificación de inventario en una sede.
 *
 * El `sede` es texto libre a propósito: es el mismo campo que ya viaja en las actas y el frontend
 * puede mandar "CALLE 77-2". El backend lo resuelve contra Sede/SedeAlias (SedesService.resolverSede)
 * y guarda siempre el código canónico. Si la variante no existe en el catálogo, responde 400
 * en vez de inventar una sede nueva.
 */
export class CrearChecklistSedeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  sede: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  observaciones?: string;

  /**
   * Vínculo opcional con una operación (MOV-AAAA-NNNNNN) existente. Se valida contra Asignacion
   * porque es lo que permite reconstruir "qué verificaciónFuero de la devolución X".
   */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  codigoOperacion?: string;

  /** Permite abrir la verificación con fecha propia (auditoría retroactiva); por defecto, hoy. */
  @IsOptional()
  @IsDateString()
  fecha?: string;
}

export class ResolverItemChecklistDto {
  @IsEnum(ResultadoItemChecklist)
  resultado: ResultadoItemChecklist;

  /**
   * Obligatoria en la práctica cuando el resultado es NO_CUMPLE: el servicio la exige junto con
   * `cantidadDetectada` para no aceptar un hallazgo vacío.
   */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  observacion?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  cantidadDetectada?: number;
}

export class FiltrosChecklistSedeDto {
  @IsOptional()
  @IsEnum(TipoItemChecklistSede)
  tipoItem?: TipoItemChecklistSede;

  @IsOptional()
  @IsEnum(ResultadoItemChecklist)
  resultado?: ResultadoItemChecklist;
}