import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { TipoDispositivo } from '../../../common/constants/categorias-activo.constant';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';

export class ListarLotesQueryDto extends PaginacionQueryDto {
  @ApiPropertyOptional({
    enum: TipoDispositivo,
    description: 'Solo lotes de este tipo de dispositivo (DIADEMA o YUBIKEY). Sin el parámetro, devuelve todos.',
  })
  @IsOptional()
  @IsEnum(TipoDispositivo)
  tipoDispositivo?: TipoDispositivo;
}
