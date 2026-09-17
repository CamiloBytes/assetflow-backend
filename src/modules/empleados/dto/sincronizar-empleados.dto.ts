import { IsOptional, IsString } from 'class-validator';

export class SincronizarEmpleadosDto {
  // Opcional: si no se envía, se usa la ruta configurada en CUBO_EMPLEADOS_PATH (.env).
  // Solo se necesita para pruebas puntuales contra otro archivo.
  @IsOptional()
  @IsString()
  filePath?: string;
}