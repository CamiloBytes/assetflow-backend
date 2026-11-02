import { Type } from 'class-transformer';
import { IsInt, IsString, Min } from 'class-validator';

export class ImportarHistoricoDto {
  @IsString()
  filePath: string; // ruta del archivo subido previamente (ver nota de seguridad en el controller)

  @IsInt()
  @Type(() => Number)
  idCategoriaActivo: number;

  // Sede donde quedan los activos que cree la carga (id de GET /sedes).
  @IsInt()
  @Min(1)
  @Type(() => Number)
  idSede: number;
}
