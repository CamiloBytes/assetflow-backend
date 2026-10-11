import { IsEnum, IsOptional } from 'class-validator';
import { EstadoChecklistSede } from '@prisma/client';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarChecklistsQueryDto extends PaginacionQueryDto {
  @IsOptional() @IsEnum(EstadoChecklistSede) estado?: EstadoChecklistSede;
}
