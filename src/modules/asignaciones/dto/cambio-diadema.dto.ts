import { Type } from 'class-transformer';
import { IsDefined, IsInt, IsOptional, IsString, ValidateNested } from 'class-validator';
import { DevolucionDto } from './devolucion.dto';

/**
 * Cambio de unidad: el empleado devuelve la unidad que tenía asignada y recibe otra en el MISMO
 * movimiento (no dos movimientos sueltos — ambas filas comparten codigoOperacion).
 *
 * `idActivoNuevo` es el activo que ENTRA. El que sale es el de la asignación destino de la ruta,
 * de modo que no puede ambiguamente ser "otra cualquiera".
 */
export class CambioDiademaDto {
  @IsInt()
  idActivoNuevo!: number;

  @IsOptional()
  @IsString()
  observacionesEntrega?: string;

  /**
   * Inspección de la unidad que SALE. Obligatoria: toda devolución, también la que ocurre dentro de
   * un cambio, pasa por el cuestionario y el backend calcula su resultado.
   */
  @IsDefined({ message: 'devolucion es obligatoria: la unidad que sale debe pasar por el cuestionario de inspección' })
  @ValidateNested()
  @Type(() => DevolucionDto)
  devolucion!: DevolucionDto;
}
