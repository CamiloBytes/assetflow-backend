import { IsOptional, IsString } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarSedesQueryDto extends PaginacionQueryDto {
  @IsOptional() @IsString() ciudades?: string;
}
