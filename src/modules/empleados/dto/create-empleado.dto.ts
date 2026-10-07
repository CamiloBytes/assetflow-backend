import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { EstadoLaboral } from '@prisma/client';

export class CreateEmpleadoDto {
  @IsString()
  identificacion!: string;

  @IsString()
  nombre!: string;

  @IsOptional()
  @IsInt()
  @Type(() => Number)
  idArea?: number;

  @IsOptional()
  @IsString()
  cargo?: string;

  @IsOptional()
  @IsEnum(EstadoLaboral)
  estadoLaboral?: EstadoLaboral;
}