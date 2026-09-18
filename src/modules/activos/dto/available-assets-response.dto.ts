import { ApiProperty } from '@nestjs/swagger';

export class AvailableAssetItemDto {
  @ApiProperty({ description: 'ID del activo', example: 7854 })
  id: number;

  @ApiProperty({ description: 'Número único del activo', example: '1528-38059' })
  numeroActivo: string;

  @ApiProperty({ description: 'Número de serie', example: 'SN123456', nullable: true })
  serial: string | null;

  @ApiProperty({ description: 'Marca del tipo de activo', example: 'LOGITECH', nullable: true })
  marca: string | null;

  @ApiProperty({ description: 'Modelo del tipo de activo', example: 'H390', nullable: true })
  modelo: string | null;

  @ApiProperty({ description: 'Identificador padre del tipo de activo', example: 'LOGITECH-H390', nullable: true })
  identificadorPadre: string | null;
}

export class PaginationDto {
  @ApiProperty({ description: 'Página actual', example: 1 })
  page: number;

  @ApiProperty({ description: 'Elementos por página', example: 20 })
  limit: number;

  @ApiProperty({ description: 'Total de elementos que coinciden con los filtros', example: 194 })
  total: number;

  @ApiProperty({ description: 'Total de páginas', example: 10 })
  totalPages: number;
}

export class PaginatedAvailableAssetsResponseDto {
  @ApiProperty({ description: 'Lista de activos disponibles', type: [AvailableAssetItemDto] })
  items: AvailableAssetItemDto[];

  @ApiProperty({ description: 'Información de paginación', type: PaginationDto })
  pagination: PaginationDto;
}
