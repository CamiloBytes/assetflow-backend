import { IsInt } from 'class-validator';
import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { DatosBaseLoteDto } from './datos-base-lote.dto';

export class CreateLoteActivosDto extends DatosBaseLoteDto {
  @IsInt()
  @EnteroPositivo()
  idCategoriaActivo: number;
}
