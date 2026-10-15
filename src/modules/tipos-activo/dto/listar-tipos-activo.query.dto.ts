import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarTiposActivoQueryDto extends PaginacionQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) idCategoriaActivo?: number;
  @IsOptional() @IsString() marca?: string;
  @IsOptional() @IsString() q?: string;
}
