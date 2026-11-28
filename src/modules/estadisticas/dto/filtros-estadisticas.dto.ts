import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import type { Prisma } from '@prisma/client';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsInt, IsOptional, Min } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

/** Filtros de estadísticas; `pagina`/`limite` aplican a las listas tabulares (5 por página por defecto). */
export class FiltrosEstadisticasDto extends PaginacionQueryDto {
  /** Solo servidor: no decorado ni aceptado como query. */
  scopeActivo?: Prisma.ActivoWhereInput;
  @ApiPropertyOptional({ description: 'Fecha inicio del periodo (ISO 8601). Default: hace 30 días.', example: '2026-08-22' })
  @IsOptional()
  @IsDateString()
  desde?: string;

  @ApiPropertyOptional({ description: 'Fecha fin del periodo (ISO 8601). Default: hoy.', example: '2026-09-21' })
  @IsOptional()
  @IsDateString()
  hasta?: string;

  @ApiPropertyOptional({ description: 'Filtrar por categoría de activo', example: 1 })
  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  @Min(1)
  idCategoriaActivo?: number;

  @ApiPropertyOptional({ description: 'Filtrar por tipo de activo', example: 2 })
  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  @Min(1)
  idTipoActivo?: number;

  @ApiPropertyOptional({ description: 'Filtrar por área', example: 1 })
  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  @Min(1)
  idArea?: number;

  @ApiPropertyOptional({
    description:
      'Filtrar por sede (id del catálogo /sedes). Aplica a inventario, garantías, asignaciones, empleados inactivos, actas y diademas; ' +
      'solicitudes no tienen sede y lo ignoran.',
    example: 1,
  })
  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  @Min(1)
  idSede?: number;
}
