import { IsEnum, IsOptional } from 'class-validator';
import { TipoDispositivo } from '../../../common/constants/categorias-activo.constant';
import { DatosBaseLoteDto } from '../../activos/dto/datos-base-lote.dto';

export class CreateLoteDiademasDto extends DatosBaseLoteDto {
  @IsOptional()
  @IsEnum(TipoDispositivo)
  tipoDispositivo?: TipoDispositivo;
}
