import { IsIn, IsOptional } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarNotificacionesQueryDto extends PaginacionQueryDto {
  @IsOptional() @IsIn(['true', 'false']) soloNoLeidas?: string;
}
