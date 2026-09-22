import { ApiProperty } from '@nestjs/swagger';

export class PorEstadoSolicitudesDto {
  @ApiProperty({ example: 8 })
  PENDIENTE: number;

  @ApiProperty({ example: 24 })
  APROBADA: number;

  @ApiProperty({ example: 4 })
  RECHAZADA: number;
}

export class DetallePorTipoDto {
  @ApiProperty({ example: 18 })
  total: number;

  @ApiProperty({ example: 3 })
  pendientes: number;

  @ApiProperty({ example: 14 })
  aprobadas: number;

  @ApiProperty({ example: 1 })
  rechazadas: number;
}

export class PorTipoSolicitudesDto {
  @ApiProperty()
  BAJA: DetallePorTipoDto;

  @ApiProperty()
  DESCUENTO: DetallePorTipoDto;
}

export class PuntoTendenciaDto {
  @ApiProperty({ example: '2026-07' })
  mes: string;

  @ApiProperty({ example: 5 })
  bajas: number;

  @ApiProperty({ example: 3 })
  descuentos: number;

  @ApiProperty({ example: 6 })
  aprobadas: number;

  @ApiProperty({ example: 1 })
  rechazadas: number;
}

export class DetallePendienteDto {
  @ApiProperty({ example: 15 })
  id: number;

  @ApiProperty({ example: 'BAJA' })
  tipoSolicitud: string;

  @ApiProperty()
  activo: { numeroActivo: string; marca: string; modelo: string | null };

  @ApiProperty({ example: 'tecnico@empresa.com' })
  solicitante: string;

  @ApiProperty({ example: '2026-09-10T14:30:00.000Z' })
  fechaSolicitud: string;

  @ApiProperty({ example: 11 })
  diasPendiente: number;

  @ApiProperty({ example: 'Diadema con daño físico irreparable' })
  motivo: string;
}

export class SolicitudesStatsResponseDto {
  @ApiProperty()
  porEstado: PorEstadoSolicitudesDto;

  @ApiProperty()
  porTipo: PorTipoSolicitudesDto;

  @ApiProperty({ type: [PuntoTendenciaDto] })
  tendenciaMensual: PuntoTendenciaDto[];

  @ApiProperty({ example: 3.2 })
  tiempoPromedioResolucionDias: number;

  @ApiProperty({ example: 4500000, nullable: true })
  valorTotalDescuentosAprobados: number | null;

  @ApiProperty({ type: [DetallePendienteDto] })
  detallePendientes: DetallePendienteDto[];
}
