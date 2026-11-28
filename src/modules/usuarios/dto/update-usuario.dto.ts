import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { IsEmail, IsInt, IsOptional, IsString, MinLength } from 'class-validator';

export class UpdateUsuarioDto {
  @IsOptional()
  @IsString()
  nombre?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(5, { message: 'El documento debe tener al menos 5 caracteres' })
  documento?: string;

  @IsOptional()
  @EnteroPositivo()
  @IsInt()
  idRol?: number;

  // Traslado de sede principal (solo TECNICO / TECNICO_II).
  @IsOptional()
  @EnteroPositivo()
  @IsInt()
  idSede?: number;
}
