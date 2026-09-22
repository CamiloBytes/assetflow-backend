import { ApiProperty } from '@nestjs/swagger';

export class AssignmentDataDto {
  @ApiProperty({ description: 'ID de la asignación creada', example: 501 })
  id: number;

  @ApiProperty({ description: 'ID del activo asignado', example: 7854 })
  idActivo: number;

  @ApiProperty({ description: 'ID del empleado receptor', example: 42 })
  idEmpleado: number;

  @ApiProperty({ description: 'Fecha y hora de la asignación', example: '2026-09-18T16:00:00.000Z' })
  fechaAsignacion: Date;

  @ApiProperty({ description: 'Tipo de asignación', example: 'PERMANENTE' })
  tipoAsignacion: string;
}

export class CreateAsignacionResponseDto {
  @ApiProperty({ description: 'Indica si la operación fue exitosa', example: true })
  success: boolean;

  @ApiProperty({ description: 'Mensaje descriptivo del resultado', example: 'Activo asignado correctamente' })
  message: string;

  @ApiProperty({ description: 'Datos de la asignación creada', type: AssignmentDataDto })
  assignment: AssignmentDataDto;
}
