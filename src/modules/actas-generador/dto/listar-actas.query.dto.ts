import { IsDateString, IsEnum, IsIn, IsOptional, IsString } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';
import { EstadoActaDocumento, TipoOperacionActa } from '@prisma/client';

export class ListarActasQueryDto extends PaginacionQueryDto {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() documento?: string;
  @IsOptional() @IsEnum(TipoOperacionActa) tipoOperacion?: TipoOperacionActa;
  @IsOptional() @IsEnum(EstadoActaDocumento) estado?: EstadoActaDocumento;
  /** `true`: solo actas de devolución cuya asignación generó una solicitud de descuento. */
  @IsOptional() @IsIn(['true']) conDescuento?: 'true';
  @IsOptional() @IsDateString() desde?: string;
  @IsOptional() @IsDateString() hasta?: string;
}
