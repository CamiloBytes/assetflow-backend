import { IsBoolean, IsOptional, IsString, ValidateIf } from 'class-validator';
import { StrictBoolean } from '../../../common/transforms/strict-boolean.transform';

/**
 * Reporta que una diadema YA DADA DE BAJA reapareció físicamente (puntos 7/8/17 del ciclo de
 * vida de devoluciones). No revive la fila (irreversible): si es funcional, se crea una fila
 * NUEVA con placa nueva (replaqueteo) y la anterior queda igual, dada de baja, para siempre.
 */
export class ReaparicionDiademaDto {
  @IsBoolean()
  @StrictBoolean()
  funcional!: boolean;

  // Obligatoria solo si funcional=true: la placa de la nueva fila que se crea.
  @ValidateIf((dto: ReaparicionDiademaDto) => dto.funcional === true)
  @IsString()
  nuevaPlaca?: string;

  @IsOptional()
  @IsString()
  motivo?: string;
}
