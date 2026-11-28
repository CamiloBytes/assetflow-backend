import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { EstadoLaboral } from '@prisma/client';
import { IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class EmployeeSearchDto {
  @ApiPropertyOptional({ description: 'Búsqueda por nombre, identificación, winuser o cargo' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ description: 'Número de página', default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: 'Elementos por página (máximo 50)', default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ description: 'Filtrar por estado laboral', enum: EstadoLaboral })
  @IsOptional()
  @IsEnum(EstadoLaboral)
  estadoLaboral?: EstadoLaboral;

  // Caso de uso "asignación" (sección 3 del pedido): junto con estadoLaboral=ACTIVO, excluye
  // empleados que ya tengan un activo sin devolver de esta categoría (misma regla de exclusividad
  // que valida AsignacionesService.asignar() — ver validarExclusividadPorCategoria()). El backend
  // vuelve a validar esto al momento de asignar; este filtro es solo para no ofrecerlo en la UI.
  @ApiPropertyOptional({
    description:
      'Si se envía, excluye empleados que ya tengan un activo sin devolver de esta categoría (uso: búsqueda para asignación)',
  })
  @IsOptional()
  @EnteroPositivo()
  @IsInt()
  idCategoriaActivoDisponible?: number;
}
