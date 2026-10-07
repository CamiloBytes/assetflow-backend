import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

// No incluye `estado`: activar/desactivar tiene sus propios endpoints para dejar la acción explícita.
export class UpdateProveedorDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  nombre?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  nit?: string;

  @IsOptional()
  @IsString()
  contacto?: string;

  @IsOptional()
  @IsString()
  telefono?: string;
}
