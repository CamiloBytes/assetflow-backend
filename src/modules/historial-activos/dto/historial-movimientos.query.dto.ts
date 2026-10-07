import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsOptional, IsString, Max, Min } from 'class-validator';
import { TipoMovimiento } from '@prisma/client';

/**
 * Filtros de la bitácora de movimientos de un activo.
 *
 * Son todos opcionales a propósito: `GET /historial-activos/activo/:id` sin query sigue
 * devolviendo el historial completo como antes, para no romper al frontend. Si se envía
 * `limite`, la respuesta pasa a estar paginada.
 */
export class HistorialMovimientosQueryDto {
  /** Filtra por el tipo de movimiento ya persistido en la columna (no por el prefijo de "accion"). */
  @IsOptional()
  @IsEnum(TipoMovimiento, { message: `tipoMovimiento debe ser uno de: ${Object.values(TipoMovimiento).join(', ')}` })
  tipoMovimiento?: TipoMovimiento;

  /** Recupera exactamente los eventos de una operación (agrupa un CAMBIO completo). */
  @IsOptional()
  @IsString()
  codigoOperacion?: string;

  @IsOptional()
  @IsString()
  accion?: string;

  /** Fecha inicial inclusiva (ISO 8601) sobre fechaAccion. */
  @IsOptional()
  @IsISO8601({}, { message: 'desde debe ser una fecha ISO 8601 válida' })
  desde?: string;

  /** Fecha final inclusiva (ISO 8601) sobre fechaAccion. */
  @IsOptional()
  @IsISO8601({}, { message: 'hasta debe ser una fecha ISO 8601 válida' })
  hasta?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  /** Tope duro para que un histórico grande no devuelva miles de filas de una. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limite?: number;
}