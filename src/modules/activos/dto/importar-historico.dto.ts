import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { IsInt, IsString, Min } from 'class-validator';

export class ImportarHistoricoDto {
  @IsString()
  filePath: string; // ruta del archivo subido previamente (ver nota de seguridad en el controller)

  @IsInt()
  @EnteroPositivo()
  idCategoriaActivo: number;

  // Sede donde quedan los activos que cree la carga (id de GET /sedes).
  @IsInt()
  @Min(1)
  @EnteroPositivo()
  idSede: number;
}
