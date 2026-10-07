import { IsOptional, IsString } from 'class-validator';

export class UpdateConsumoLicenciaDto {
  @IsOptional()
  @IsString()
  observaciones?: string;
}
