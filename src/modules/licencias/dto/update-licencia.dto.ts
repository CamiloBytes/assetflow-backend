import { IsOptional, IsString } from 'class-validator';
import { DatosComunesLicenciaDto } from './datos-comunes-licencia.dto';

export class UpdateLicenciaDto extends DatosComunesLicenciaDto {
  @IsOptional()
  @IsString()
  producto?: string;

  @IsOptional()
  @IsString()
  fabricante?: string;
}
