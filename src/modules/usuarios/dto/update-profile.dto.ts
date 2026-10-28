import { IsOptional, IsString, Matches, MinLength } from 'class-validator';

/**
 * Datos que el propio usuario puede cargar. El nombre, el correo y el rol no: los gestiona
 * ADMIN_SISTEMA (el nombre viene del IdP). La cédula solo se puede cargar una vez.
 */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(5, { message: 'El documento debe tener al menos 5 caracteres' })
  documento?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9]{7,15}$/, { message: 'El teléfono debe tener entre 7 y 15 dígitos (puede iniciar con +)' })
  telefono?: string;
}
