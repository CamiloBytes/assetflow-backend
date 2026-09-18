import { ApiProperty } from '@nestjs/swagger';

export class AssetStatisticsResponseDto {
  @ApiProperty({ description: 'Total de activos en el sistema', example: 3831 })
  total: number;

  @ApiProperty({ description: 'Total de activos asignados actualmente', example: 3637 })
  assigned: number;

  @ApiProperty({ description: 'Total de activos disponibles para asignación', example: 194 })
  available: number;

  @ApiProperty({ description: 'Porcentaje de asignación (assigned / total * 100)', example: 94.9 })
  assignedRatio: number;

  @ApiProperty({ description: 'Porcentaje de disponibilidad (available / total * 100)', example: 5.1 })
  availableRatio: number;

  @ApiProperty({ description: 'Activos actualmente en garantía/RMA', example: 0 })
  rma: number;

  @ApiProperty({ description: 'Valor total del inventario (null cuando no está disponible)', example: null, nullable: true })
  totalInventoryValue: number | null;

  @ApiProperty({ description: 'Indica si el valor total de inventario está disponible', example: false })
  inventoryValueAvailable: boolean;
}
