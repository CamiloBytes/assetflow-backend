import { IsOptional, IsString } from 'class-validator';

export class ResolverSolicitudDto {
  @IsOptional()
  @IsString()
  observacionesRespuesta?: string;

  /** Solo al APROBAR un REPLAQUETEO: la placa que entregó el área (nueva, o la misma de la unidad). */
  @IsOptional()
  @IsString()
  placa?: string;
}
