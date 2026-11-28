import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { IsInt, IsOptional, IsString, MinLength } from 'class-validator';

// Alta manual del "identificador padre" (punto 14 del requerimiento: no se genera
// automáticamente uno por cada diadema; es una operación separada y explícita).
export class CreateTipoActivoDto {
  @IsInt()
  @EnteroPositivo()
  idCategoriaActivo: number;

  @IsString()
  @MinLength(2)
  identificadorPadre: string;

  @IsString()
  marca: string;

  @IsOptional()
  @IsString()
  modelo?: string;

  @IsOptional()
  @IsString()
  descripcion?: string;
}
