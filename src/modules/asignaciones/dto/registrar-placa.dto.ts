import { IsNotEmpty, IsString } from 'class-validator';

/** Cuerpo de PATCH /asignaciones/:id/replaquetear (solo ADMIN_ACTIVOS_TI). */
export class RegistrarPlacaDto {
  @IsString()
  @IsNotEmpty()
  nuevaPlaca!: string;
}
