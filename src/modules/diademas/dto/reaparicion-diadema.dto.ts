import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { StrictBoolean } from '../../../common/transforms/strict-boolean.transform';

/**
 * Reporta que una diadema que se daba por perdida (ya DADO_DE_BAJA, o EN_REVISION con su baja
 * pendiente) reapareció físicamente (puntos 7/8/17 del ciclo de vida de devoluciones).
 *
 * Si es funcional necesita placa: se abre una solicitud REPLAQUETEO que aprueba ADMIN_ACTIVOS_TI
 * con la placa del área. Si ese mismo administrador ya la tiene, puede enviarla en `nuevaPlaca`
 * (nueva, o la misma de la unidad) y se aprueba en el acto.
 */
export class ReaparicionDiademaDto {
  @IsBoolean()
  @StrictBoolean()
  funcional!: boolean;

  // Solo ADMIN_ACTIVOS_TI (403 para otro rol). Sin ella se crea la solicitud de replaqueteo.
  @IsOptional()
  @IsString()
  nuevaPlaca?: string;

  @IsOptional()
  @IsString()
  motivo?: string;
}
