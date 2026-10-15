import { ApiPropertyOptional } from '@nestjs/swagger';
import { EstadoSolicitud, TipoSolicitud } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional, IsString } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarHistorialSolicitudesQueryDto extends PaginacionQueryDto {
  @ApiPropertyOptional({ enum: [EstadoSolicitud.APROBADA, EstadoSolicitud.RECHAZADA] })
  @IsOptional()
  @IsIn([EstadoSolicitud.APROBADA, EstadoSolicitud.RECHAZADA])
  estado?: EstadoSolicitud;

  @ApiPropertyOptional({ enum: TipoSolicitud })
  @IsOptional()
  @IsIn(Object.values(TipoSolicitud))
  tipo?: TipoSolicitud;

  @ApiPropertyOptional({ description: 'Resueltas desde esta fecha (AAAA-MM-DD)' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  desde?: Date;

  @ApiPropertyOptional({ description: 'Resueltas hasta esta fecha, inclusive (AAAA-MM-DD)' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  hasta?: Date;

  @ApiPropertyOptional({ description: 'Número de activo, nombre o documento del colaborador' })
  @IsOptional()
  @IsString()
  q?: string;
}
