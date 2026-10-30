import { ApiPropertyOptional } from '@nestjs/swagger';
import { EstadoIdentificacion } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarIdentificacionesQueryDto extends PaginacionQueryDto {
  @ApiPropertyOptional({ enum: EstadoIdentificacion })
  @IsOptional()
  @IsEnum(EstadoIdentificacion)
  estado?: EstadoIdentificacion;

  @ApiPropertyOptional({ description: 'Solo las pendientes cuyo plazo ya venció' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  vencidas?: boolean;

  @ApiPropertyOptional({ description: 'Placa de la unidad esperada, o nombre/documento de quien la entregó' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class ResolverIdentificacionDto {
  @IsString()
  @MinLength(10, { message: 'Explica la decisión (mínimo 10 caracteres): queda como constancia.' })
  observaciones!: string;
}
