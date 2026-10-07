import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, MinLength } from 'class-validator';

export class CreateUsuarioDto {
  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  nombre?: string;

  // Cédula: obligatoria para usuarios nuevos — las actas de entrega/devolución la necesitan para
  // identificar realmente a quien firma como técnico (ver ActasGeneradorService).
  @IsString()
  @MinLength(5, { message: 'El documento debe tener al menos 5 caracteres' })
  documento: string;

  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  password: string;

  @IsInt()
  @Type(() => Number)
  idRol: number;
}
