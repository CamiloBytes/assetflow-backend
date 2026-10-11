import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { EstadoActaDocumento, TipoOperacionActa } from '@prisma/client';

export class ListarActasQueryDto {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() documento?: string;
  @IsOptional() @IsEnum(TipoOperacionActa) tipoOperacion?: TipoOperacionActa;
  @IsOptional() @IsEnum(EstadoActaDocumento) estado?: EstadoActaDocumento;
  @IsOptional() @IsDateString() desde?: string;
  @IsOptional() @IsDateString() hasta?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pagina?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limite?: number;
}
