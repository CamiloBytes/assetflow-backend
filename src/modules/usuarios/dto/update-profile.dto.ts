import { IsOptional, IsString, MinLength } from 'class-validator';

/** Datos básicos que el propio usuario puede cambiar. El correo y el rol no: los gestiona ADMIN_SISTEMA. */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  nombre?: string;

  @IsOptional()
  @IsString()
  @MinLength(5, { message: 'El documento debe tener al menos 5 caracteres' })
  documento?: string;
}
