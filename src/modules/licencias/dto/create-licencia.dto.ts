import { IsDateString, IsInt, IsPositive, IsString, MinLength } from 'class-validator';
import { DatosComunesLicenciaDto } from './datos-comunes-licencia.dto';

export class CreateLicenciaDto extends DatosComunesLicenciaDto {
  @IsString()
  @MinLength(2)
  producto!: string;

  @IsString()
  @MinLength(2)
  fabricante!: string;

  @IsInt()
  @IsPositive()
  cantidadAdquirida!: number;

  @IsDateString()
  fechaAdquisicion!: string;
}
