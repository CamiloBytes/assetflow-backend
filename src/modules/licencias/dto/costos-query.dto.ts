import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsOptional } from 'class-validator';

export const AGRUPACIONES_COSTOS = ['campana', 'area', 'producto', 'proveedor', 'periodo'] as const;
export type AgrupacionCostos = (typeof AGRUPACIONES_COSTOS)[number];

export class CostosQueryDto extends PaginacionQueryDto {
  @ApiPropertyOptional({
    description: 'Si se omite, la respuesta incluye las 5 agrupaciones. Si se indica, filtra a una sola.',
    enum: AGRUPACIONES_COSTOS,
  })
  @IsOptional()
  @IsIn(AGRUPACIONES_COSTOS)
  agrupacion?: AgrupacionCostos;

  @ApiPropertyOptional({ description: 'Filtra por fechaAdquisicion >= desde (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  desde?: string;

  @ApiPropertyOptional({ description: 'Filtra por fechaAdquisicion <= hasta (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  hasta?: string;
}
