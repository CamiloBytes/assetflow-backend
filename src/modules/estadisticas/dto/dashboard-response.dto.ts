import { ApiProperty } from '@nestjs/swagger';

export class PeriodoDto {
  @ApiProperty({ example: '2026-08-22' })
  desde: string;

  @ApiProperty({ example: '2026-09-21' })
  hasta: string;
}

export class InventarioResumenDto {
  @ApiProperty({ example: 0 })
  reservadosTraslado: number;

  @ApiProperty({ example: 0 })
  enTransito: number;

  @ApiProperty({ example: 3831 })
  total: number;

  @ApiProperty({ example: 194 })
  disponibles: number;

  @ApiProperty({ example: 3637 })
  asignados: number;

  @ApiProperty({ example: 0 })
  enGarantia: number;

  @ApiProperty({ example: 0 })
  dadosDeBaja: number;

  @ApiProperty({ example: 383100000, nullable: true })
  valorTotal: number | null;
}

export class SolicitudesResumenDto {
  @ApiProperty()
  pendientes: { bajas: number; descuentos: number };

  @ApiProperty()
  resueltasPeriodo: { aprobadas: number; rechazadas: number };

  @ApiProperty({ example: 85.7 })
  tasaAprobacion: number;

  @ApiProperty({ example: 3.2 })
  tiempoPromedioResolucionDias: number;
}

export class AsignacionesResumenDto {
  @ApiProperty({ example: 3637 })
  abiertas: number;

  @ApiProperty({ example: 142 })
  cerradasPeriodo: number;

  @ApiProperty({ example: 45.6 })
  duracionPromedioDias: number;
}

export class EmpleadosInactivosResumenDto {
  @ApiProperty({ example: 15 })
  conActivosPendientes: number;

  @ApiProperty({ example: 23 })
  totalActivosPendientes: number;

  @ApiProperty({ example: 2300000, nullable: true })
  valorPendiente: number | null;
}

export class GarantiasResumenDto {
  @ApiProperty({ example: 120 })
  activas: number;

  @ApiProperty({ example: 15 })
  vencenEn30Dias: number;

  @ApiProperty({ example: 30 })
  vencenEn60Dias: number;
}

export class ActasResumenDto {
  @ApiProperty({ example: 284 })
  generadasPeriodo: number;

  @ApiProperty({ example: 98.2 })
  tasaExito: number;
}

export class DashboardResponseDto {
  @ApiProperty()
  periodo: PeriodoDto;

  @ApiProperty()
  inventario: InventarioResumenDto;

  @ApiProperty()
  solicitudes: SolicitudesResumenDto;

  @ApiProperty()
  asignaciones: AsignacionesResumenDto;

  @ApiProperty()
  empleadosInactivos: EmpleadosInactivosResumenDto;

  @ApiProperty()
  garantias: GarantiasResumenDto;

  @ApiProperty()
  actas: ActasResumenDto;
}
