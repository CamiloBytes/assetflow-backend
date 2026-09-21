import { ApiProperty } from '@nestjs/swagger';

export class PorEstadoActasDto {
  @ApiProperty({ example: 530 })
  LISTA: number;

  @ApiProperty({ example: 12 })
  ERROR: number;

  @ApiProperty({ example: 0 })
  PROCESANDO: number;
}

export class PorTipoOperacionActasDto {
  @ApiProperty({ example: 280 })
  ASIGNACION: number;

  @ApiProperty({ example: 262 })
  DEVOLUCION: number;
}

export class PorSedeActasDto {
  @ApiProperty({ example: '772' })
  sede: string;

  @ApiProperty({ example: 320 })
  cantidad: number;
}

export class PuntoTendenciaActasDto {
  @ApiProperty({ example: '2026-07' })
  mes: string;

  @ApiProperty({ example: 180 })
  generadas: number;

  @ApiProperty({ example: 5 })
  errores: number;
}

export class ActasStatsResponseDto {
  @ApiProperty({ example: 542 })
  totalGeneradas: number;

  @ApiProperty()
  porEstado: PorEstadoActasDto;

  @ApiProperty({ example: 97.8 })
  tasaExito: number;

  @ApiProperty()
  porTipoOperacion: PorTipoOperacionActasDto;

  @ApiProperty()
  porTipoActivo: Record<string, number>;

  @ApiProperty({ type: [PorSedeActasDto] })
  porSede: PorSedeActasDto[];

  @ApiProperty({ type: [PuntoTendenciaActasDto] })
  tendenciaMensual: PuntoTendenciaActasDto[];
}
