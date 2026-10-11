import { IsDateString, IsOptional } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarActasPeriodoQueryDto extends PaginacionQueryDto {
  @IsOptional() @IsDateString() desde?: string;
  @IsOptional() @IsDateString() hasta?: string;
}
