import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { IsEnum, IsInt, IsString, MinLength } from 'class-validator';
import { TipoSolicitud } from '@prisma/client';

export class CreateSolicitudDto {
  @IsInt()
  @EnteroPositivo()
  idActivo: number;

  @IsEnum(TipoSolicitud)
  tipoSolicitud: TipoSolicitud;

  @IsString()
  @MinLength(10, { message: 'El motivo debe ser lo suficientemente descriptivo' })
  motivo: string;
}
