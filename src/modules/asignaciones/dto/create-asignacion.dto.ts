import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { TipoAsignacion } from '@prisma/client';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateAsignacionDto {
  @IsInt()
  idActivo!: number;

  // ID del empleado existente en BD. Si se envía, se usa el empleado existente.
  // Si NO se envía y tipoAsignacion=TEMPORAL, se crea un empleado temporal automáticamente.
  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  idEmpleado?: number;

  @IsOptional()
  @IsString()
  observacionesEntrega?: string;

  @IsOptional()
  @IsEnum(TipoAsignacion)
  tipoAsignacion?: TipoAsignacion;

  // --- Campos para asignaciones TEMPORALES cuando el empleado NO existe en BD ---

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la persona temporal es requerido cuando no se envía idEmpleado en asignación temporal' })
  nombrePersonaTemporal?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'La identificación de la persona temporal es requerida cuando no se envía idEmpleado en asignación temporal' })
  identificacionPersonaTemporal?: string;

  // Responsable de la persona mientras se actualiza su estado (TEMPORAL): un usuario del sistema
  // (idFormador) O un empleado cualquiera (idEmpleadoResponsable). Se exige uno de los dos.
  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  idFormador?: number;

  // Empleado que actúa como responsable. Solo queda en el historial; no va en el acta.
  @IsOptional()
  @IsInt()
  @EnteroPositivo()
  idEmpleadoResponsable?: number;
}
