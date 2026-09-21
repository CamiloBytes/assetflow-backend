import { ApiProperty } from '@nestjs/swagger';

export class PorTipoAsignacionDto {
  @ApiProperty({ example: 3600 })
  PERMANENTE: number;

  @ApiProperty({ example: 37 })
  TEMPORAL: number;
}

export class DevolucionesDto {
  @ApiProperty({ example: 120 })
  sinNovedad: number;

  @ApiProperty({ example: 22 })
  conNovedad: number;
}

export class PorAreaAsignacionesDto {
  @ApiProperty({ example: 'OPERACIONES' })
  area: string;

  @ApiProperty({ example: 2800 })
  asignacionesActivas: number;
}

export class PuntoTendenciaAsignacionesDto {
  @ApiProperty({ example: '2026-07' })
  mes: string;

  @ApiProperty({ example: 45 })
  asignaciones: number;

  @ApiProperty({ example: 38 })
  devoluciones: number;
}

export class AsignacionesStatsResponseDto {
  @ApiProperty({ example: 3637 })
  abiertas: number;

  @ApiProperty({ example: 142 })
  cerradasPeriodo: number;

  @ApiProperty({ example: 45.6 })
  duracionPromedioDias: number;

  @ApiProperty()
  porTipoAsignacion: PorTipoAsignacionDto;

  @ApiProperty()
  devoluciones: DevolucionesDto;

  @ApiProperty({ type: [PorAreaAsignacionesDto] })
  porArea: PorAreaAsignacionesDto[];

  @ApiProperty({ type: [PuntoTendenciaAsignacionesDto] })
  tendenciaMensual: PuntoTendenciaAsignacionesDto[];
}
