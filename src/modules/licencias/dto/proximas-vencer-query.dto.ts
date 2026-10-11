import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

export class ProximasVencerQueryDto extends PaginacionQueryDto {
  @ApiPropertyOptional({ description: 'Días de anticipación', default: 30 })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  @Min(1)
  dias?: number;
}
