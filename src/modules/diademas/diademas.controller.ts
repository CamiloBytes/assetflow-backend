import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { EstadoActivo } from '@prisma/client';
import { DiademasService } from './diademas.service';

@ApiTags('Diademas')
@Controller({ path: 'diademas', version: '1' })
export class DiademasController {
  constructor(private readonly diademasService: DiademasService) {}

  @Get()
  @ApiOperation({ summary: 'Listar diademas (inventario)' })
  @ApiQuery({ name: 'estado', required: false, enum: EstadoActivo })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findAll(
    @Query('estado') estado?: EstadoActivo,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.diademasService.findAll({
      estado,
      q,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('disponibles')
  @ApiOperation({ summary: 'Diademas disponibles para asignar' })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findDisponibles(
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.diademasService.findDisponibles(
      q,
      page ? parseInt(page, 10) : undefined,
      limit ? parseInt(limit, 10) : undefined,
    );
  }

  @Get('estadisticas')
  @ApiOperation({ summary: 'Estadísticas de diademas' })
  estadisticas() {
    return this.diademasService.estadisticas();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener diadema por ID' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.diademasService.findOne(id);
  }
}
