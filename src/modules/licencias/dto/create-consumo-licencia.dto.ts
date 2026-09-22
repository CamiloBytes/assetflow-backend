import { IsInt, IsOptional, IsPositive, IsString } from 'class-validator';

export class CreateConsumoLicenciaDto {
  @IsInt()
  @IsPositive()
  idEmpleado!: number;

  @IsOptional()
  @IsString()
  observaciones?: string;
}
