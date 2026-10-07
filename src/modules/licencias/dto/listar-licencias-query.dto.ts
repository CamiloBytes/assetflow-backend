import { ApiPropertyOptional } from '@nestjs/swagger';
import { EstadoLicencia } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class ListarLicenciasQueryDto {
  @ApiPropertyOptional({ enum: EstadoLicencia })
  @IsOptional()
  @IsEnum(EstadoLicencia)
  estado?: EstadoLicencia;

  @ApiPropertyOptional({ description: 'Búsqueda libre por producto, fabricante o campaña' })
  @IsOptional()
  @IsString()
  q?: string;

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
