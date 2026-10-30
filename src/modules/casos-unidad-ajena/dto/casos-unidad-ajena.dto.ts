import { ApiPropertyOptional } from '@nestjs/swagger';
import { EstadoCasoUnidadAjena, ResolucionCasoUnidadAjena } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarCasosUnidadAjenaQueryDto extends PaginacionQueryDto {
  @ApiPropertyOptional({ enum: EstadoCasoUnidadAjena })
  @IsOptional()
  @IsEnum(EstadoCasoUnidadAjena)
  estado?: EstadoCasoUnidadAjena;

  @ApiPropertyOptional({ description: 'Placa de cualquiera de las dos unidades, o nombre/documento de quien la entregó o del titular' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class ResolverCasoUnidadAjenaDto {
  @IsEnum(ResolucionCasoUnidadAjena, {
    message: `resolucion debe ser una de: ${Object.values(ResolucionCasoUnidadAjena).join(', ')}`,
  })
  resolucion!: ResolucionCasoUnidadAjena;

  @IsString()
  @MinLength(10, { message: 'Explica la decisión (mínimo 10 caracteres): queda como constancia.' })
  observaciones!: string;
}
