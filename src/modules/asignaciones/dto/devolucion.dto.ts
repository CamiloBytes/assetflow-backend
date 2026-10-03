import { IsBoolean, IsOptional, IsString, ValidateIf } from 'class-validator';
import { StrictBoolean } from '../../../common/transforms/strict-boolean.transform';

/**
 * Captura lo que el técnico observa físicamente al recibir una devolución. El backend decide
 * TODO lo demás (si coincide con lo asignado, si corresponde baja/descuento/replaqueteo) a
 * partir de estos hechos — ver AsignacionesService.devolver().
 */
export class DevolucionDto {
  // true = el usuario entrega la diadema sin ninguna placa/numeroActivo visible.
  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  sinPlaca?: boolean;

  // Obligatorio cuando sinPlaca no es true: la placa (numeroActivo) de la unidad físicamente
  // entregada, exista o no en el sistema, coincida o no con la asignada.
  @ValidateIf((dto: DevolucionDto) => dto.sinPlaca !== true)
  @IsString()
  numeroActivoRecibido?: string;

  // Solo relevante cuando sinPlaca=true: el técnico confirma, por un medio confiable (serial,
  // inspección física), que es efectivamente la misma unidad que tenía asignada el empleado.
  // Si se omite (o es false) con sinPlaca=true, se trata como NO identificada.
  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  mismaUnidadConfirmada?: boolean;

  // Placa nueva a asignar cuando la devolución sin placa se confirma como la misma unidad Y
  // resulta funcional (caso "sin placa + misma diadema + funcional" => replaqueteo inmediato,
  // la unidad nunca fue dada de baja así que no aplica la regla de fila nueva).
  @ValidateIf((dto: DevolucionDto) => dto.sinPlaca === true && dto.mismaUnidadConfirmada === true)
  @IsString()
  nuevaPlaca?: string;

  // Evaluación física obligatoria de la unidad que el técnico tiene en sus manos (la
  // recibida). Determina daño/baja/descuento cuando corresponde.
  @IsBoolean()
  @StrictBoolean()
  funcional!: boolean;

  @IsOptional()
  @IsString()
  observacionesDevolucion?: string;
}
