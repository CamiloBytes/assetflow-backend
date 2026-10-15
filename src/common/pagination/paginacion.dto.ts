import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** Query estándar de paginación: `?pagina=1&limite=10`. */
export class PaginacionQueryDto {
  @ApiPropertyOptional({ description: 'Número de página (desde 1).', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @ApiPropertyOptional({ description: 'Elementos por página (por defecto 10; en estadísticas 5).', example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limite?: number;
}
