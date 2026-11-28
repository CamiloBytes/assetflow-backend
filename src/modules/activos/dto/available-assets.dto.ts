import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class AvailableAssetsDto {
  @ApiPropertyOptional({ description: 'Búsqueda por número de activo, serial, marca, modelo o identificador padre' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ description: 'Solo activos de esta sede (id de GET /sedes)' })
  @IsOptional()
  @EnteroPositivo()
  @IsNumber()
  @Min(1)
  idSede?: number;

  @ApiPropertyOptional({ description: 'Número de página', default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: 'Elementos por página (máximo 100)', default: 10, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  limit?: number;
}
