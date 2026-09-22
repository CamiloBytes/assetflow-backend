import { ApiProperty } from '@nestjs/swagger';

export class PorTipoGarantiasDto {
  @ApiProperty({ example: 2 })
  idTipoActivo: number;

  @ApiProperty({ example: 'LOGITECH' })
  identificadorPadre: string;

  @ApiProperty({ example: 80 })
  activas: number;

  @ApiProperty({ example: 10 })
  vencenEn30Dias: number;
}

export class GarantiaProximaDto {
  @ApiProperty({ example: '1528-38059' })
  numeroActivo: string;

  @ApiProperty({ example: 'LOGITECH' })
  marca: string;

  @ApiProperty({ example: '2026-10-15T00:00:00.000Z' })
  fechaFinGarantia: string;

  @ApiProperty({ example: 24 })
  diasRestantes: number;

  @ApiProperty({ nullable: true })
  loteCompra: { proveedor: string | null; numeroFactura: string | null } | null;
}

export class GarantiasStatsResponseDto {
  @ApiProperty({ example: 120 })
  activas: number;

  @ApiProperty({ example: 15 })
  vencenEn30Dias: number;

  @ApiProperty({ example: 30 })
  vencenEn60Dias: number;

  @ApiProperty({ example: 45 })
  vencenEn90Dias: number;

  @ApiProperty({ type: [PorTipoGarantiasDto] })
  porTipoActivo: PorTipoGarantiasDto[];

  @ApiProperty({ type: [GarantiaProximaDto] })
  proximasAVencer: GarantiaProximaDto[];
}
