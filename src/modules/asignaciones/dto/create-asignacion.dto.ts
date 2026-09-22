import { TipoAsignacion } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString } from 'class-validator';

export class CreateAsignacionDto {
  @IsInt()
  idActivo!: number;

  @IsInt()
  idEmpleado!: number;

  @IsOptional()
  @IsString()
  observacionesEntrega?: string;

  // TEMPORAL: para asesores que aún no están contratados formalmente por RRHH
  // (ej. campañas hispanas en proceso de contratación). Permite asignar aunque
  // el empleado siga INACTIVO; cuando RRHH lo active, la asignación no se toca.
  @IsOptional()
  @IsEnum(TipoAsignacion)
  tipoAsignacion?: TipoAsignacion;
}
