import { IsInt, IsOptional, IsString } from 'class-validator';

export class CreateAsignacionDto {
  @IsInt()
  idActivo!: number;

  @IsInt()
  idEmpleado!: number;

  @IsOptional()
  @IsString()
  observacionesEntrega?: string;
}
