import { Type } from 'class-transformer';
import { IsInt, IsString } from 'class-validator';

export class ImportarHistoricoDto {
  @IsString()
  filePath: string; // ruta del archivo subido previamente (ver nota de seguridad en el controller)

  @IsInt()
  @Type(() => Number)
  idCategoriaActivo: number;
}
