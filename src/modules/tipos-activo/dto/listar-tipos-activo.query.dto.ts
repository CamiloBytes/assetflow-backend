import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarTiposActivoQueryDto extends PaginacionQueryDto {
  @IsOptional() @EnteroPositivo() @IsInt() @Min(1) idCategoriaActivo?: number;
  @IsOptional() @IsString() marca?: string;
  @IsOptional() @IsString() q?: string;
}
