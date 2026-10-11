import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, Max, Min, IsOptional } from 'class-validator';
import { Type } from 'class-transformer';
import { FiltrosEstadisticasDto } from './filtros-estadisticas.dto';

export class FiltrosCategoriaDto extends FiltrosEstadisticasDto {
  @ApiPropertyOptional({
    description: 'Meses COMPLETOS hacia atrás que se analizan (3-24). Default: 6.',
    example: 6,
  })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  @Min(3)
  @Max(24)
  mesesHistorico?: number;

  @ApiPropertyOptional({
    description: 'Colchón de seguridad (%) sobre la demanda proyectada para la recomendación de compra (0-100). Default: 10.',
    example: 10,
  })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  @Min(0)
  @Max(100)
  margenPct?: number;
}
