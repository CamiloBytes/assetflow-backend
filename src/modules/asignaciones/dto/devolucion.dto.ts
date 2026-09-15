import { IsOptional, IsString } from 'class-validator';

export class DevolucionDto {
  @IsOptional()
  @IsString()
  observacionesDevolucion?: string;
}
