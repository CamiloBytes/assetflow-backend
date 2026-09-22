import { ApiProperty } from '@nestjs/swagger';

export class EmployeeSearchResultDto {
  @ApiProperty({ description: 'ID del empleado', example: 42 })
  id: number;

  @ApiProperty({ description: 'Número de identificación', example: '1234567890' })
  identificacion: string;

  @ApiProperty({ description: 'Nombre completo del empleado', example: 'Juan Pérez' })
  nombre: string;

  @ApiProperty({ description: 'Área o departamento', example: 'OPERACIONES', nullable: true })
  area: string | null;

  @ApiProperty({ description: 'Cargo del empleado', example: 'Analista', nullable: true })
  cargo: string | null;

  @ApiProperty({ description: 'Estado laboral actual', example: 'ACTIVO' })
  estadoLaboral: string;
}

export class EmployeePaginationDto {
  @ApiProperty({ description: 'Página actual', example: 1 })
  page: number;

  @ApiProperty({ description: 'Elementos por página', example: 10 })
  limit: number;

  @ApiProperty({ description: 'Total de elementos que coinciden con la búsqueda', example: 1 })
  total: number;

  @ApiProperty({ description: 'Total de páginas', example: 1 })
  totalPages: number;
}

export class PaginatedEmployeeResponseDto {
  @ApiProperty({ description: 'Lista de empleados encontrados', type: [EmployeeSearchResultDto] })
  items: EmployeeSearchResultDto[];

  @ApiProperty({ description: 'Información de paginación', type: EmployeePaginationDto })
  pagination: EmployeePaginationDto;
}
