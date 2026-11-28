import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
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
  @EnteroPositivo()
  idRol: number;

  // Sede principal. Obligatoria para TECNICO y TECNICO_II (lo valida el servicio según el rol);
  // las sedes de cobertura del nivel 2 se administran aparte, en Permisos.
  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  idSede?: number;
}
