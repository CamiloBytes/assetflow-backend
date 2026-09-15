import { IsOptional, IsString } from 'class-validator';

export class ResolverSolicitudDto {
  @IsOptional()
  @IsString()
  observacionesRespuesta?: string;
}
