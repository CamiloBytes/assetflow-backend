import { ApiProperty } from '@nestjs/swagger';

export class PorEstadoDto {
  @ApiProperty({ example: 'DISPONIBLE' })
  estado: string;

  @ApiProperty({ example: 194 })
  cantidad: number;

  @ApiProperty({ example: 5.1 })
  porcentaje: number;
}

export class PorTipoActivoDto {
  @ApiProperty({ example: 2 })
  idTipoActivo: number;

  @ApiProperty({ example: 'LOGITECH' })
  identificadorPadre: string;

  @ApiProperty({ example: 'LOGITECH' })
  marca: string;

  @ApiProperty({ example: 'H390', nullable: true })
  modelo: string | null;

  @ApiProperty({ example: 'Diademas', nullable: true, description: 'Categoría del tipo de activo' })
  categoria: string | null;

  @ApiProperty({ example: 1424 })
  cantidad: number;

  @ApiProperty({ example: 141000000, nullable: true })
  valorTotal: number | null;
}

export class PorCategoriaDto {
  @ApiProperty({ example: 'Diademas' })
  categoria: string;

  @ApiProperty({ example: 3831 })
  cantidad: number;

  @ApiProperty({ example: 383100000, nullable: true })
  valorTotal: number | null;
}

export class InventarioStatsResponseDto {
  @ApiProperty({ example: 3831 })
  total: number;

  @ApiProperty({ type: [PorEstadoDto] })
  porEstado: PorEstadoDto[];

  @ApiProperty({ type: [PorTipoActivoDto] })
  porTipoActivo: PorTipoActivoDto[];

  @ApiProperty({ type: [PorCategoriaDto] })
  porCategoria: PorCategoriaDto[];

  @ApiProperty({ example: 383100000, nullable: true })
  valorTotalInventario: number | null;
}
