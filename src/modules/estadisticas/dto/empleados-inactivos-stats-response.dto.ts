import { ApiProperty } from '@nestjs/swagger';

export class PorAreaEmpleadosInactivosDto {
  @ApiProperty({ example: 'OPERACIONES' })
  area: string;

  @ApiProperty({ example: 10 })
  empleados: number;

  @ApiProperty({ example: 15 })
  activosPendientes: number;
}

export class CasoCriticoDto {
  @ApiProperty()
  empleado: { nombre: string | null; identificacion: string };

  @ApiProperty({ example: 'OPERACIONES', nullable: true })
  area: string | null;

  @ApiProperty({ example: 120 })
  diasDesdeDesactivacion: number;

  @ApiProperty({ example: 3 })
  activosPendientes: number;

  @ApiProperty({ example: 300000, nullable: true })
  valorPendiente: number | null;
}

export class EmpleadosInactivosStatsResponseDto {
  @ApiProperty({ example: 15 })
  totalEmpleadosInactivosConActivos: number;

  @ApiProperty({ example: 23 })
  totalActivosPendientes: number;

  @ApiProperty({ example: 2300000, nullable: true })
  valorTotalPendiente: number | null;

  @ApiProperty({ type: [PorAreaEmpleadosInactivosDto] })
  porArea: PorAreaEmpleadosInactivosDto[];

  @ApiProperty({ example: 45.3 })
  diasPromedioDesdeDesactivacion: number;

  @ApiProperty({ type: [CasoCriticoDto] })
  casosCriticos: CasoCriticoDto[];
}
