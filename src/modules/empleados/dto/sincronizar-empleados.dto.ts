import { IsString } from 'class-validator';

export class SincronizarEmpleadosDto {
  @IsString()
  filePath!: string;
}