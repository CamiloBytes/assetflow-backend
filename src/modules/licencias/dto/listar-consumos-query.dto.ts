import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { StrictBoolean } from '../../../common/transforms/strict-boolean.transform';

export class ListarConsumosQueryDto {
  @ApiPropertyOptional({ description: 'true = solo activos, false = solo liberados. Si se omite, trae ambos.' })
  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  activo?: boolean;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  @Min(1)
  @Max(100)
  limit?: number;
}
