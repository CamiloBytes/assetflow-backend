import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { EstadoLicencia } from '@prisma/client';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { LicenciasService } from './licencias.service';
import { CreateLicenciaDto } from './dto/create-licencia.dto';
import { UpdateLicenciaDto } from './dto/update-licencia.dto';
import { CreateConsumoLicenciaDto } from './dto/create-consumo-licencia.dto';
import { RenovarLicenciaDto } from './dto/renovar-licencia.dto';

@ApiTags('Licencias')
@Controller({ path: 'licencias', version: '1' })
export class LicenciasController {
  constructor(private readonly licenciasService: LicenciasService) {}

  // --- CRUD ---

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Post()
  @ApiOperation({ summary: 'Crear una nueva licencia' })
  create(@Body() dto: CreateLicenciaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.licenciasService.create(dto, user.id);
  }

  @Get()
  @ApiOperation({ summary: 'Listar licencias' })
  @ApiQuery({ name: 'estado', required: false, enum: EstadoLicencia })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findAll(
    @Query('estado') estado?: EstadoLicencia,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.licenciasService.findAll({
      estado,
      q,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('estadisticas')
  @ApiOperation({ summary: 'Estadísticas de licencias' })
  estadisticas() {
    return this.licenciasService.estadisticas();
  }

  @Get('proximas-vencer')
  @ApiOperation({ summary: 'Licencias próximas a vencer' })
  @ApiQuery({ name: 'dias', required: false, type: Number, description: 'Días de anticipación (default 30)' })
  findProximasAVencer(@Query('dias') dias?: string) {
    return this.licenciasService.findProximasAVencer(dias ? parseInt(dias, 10) : undefined);
  }

  @Get('costos')
  @ApiOperation({ summary: 'Costos de licencias por campaña, área y proveedor' })
  findCostos() {
    return this.licenciasService.findCostos();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener licencia por ID (con consumos activos y renovaciones)' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.licenciasService.findOne(id);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar licencia' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateLicenciaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.licenciasService.update(id, dto, user.id);
  }

  // --- Consumo ---

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Post(':id/consumo')
  @ApiOperation({ summary: 'Registrar consumo de licencia (asignar a empleado)' })
  registrarConsumo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateConsumoLicenciaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.licenciasService.registrarConsumo(id, dto, user.id);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Delete(':id/consumo/:consumoId')
  @ApiOperation({ summary: 'Liberar consumo de licencia (desasignar de empleado)' })
  liberarConsumo(
    @Param('id', ParseIntPipe) id: number,
    @Param('consumoId', ParseIntPipe) consumoId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.licenciasService.liberarConsumo(id, consumoId, user.id);
  }

  // --- Renovación ---

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Post(':id/renovar')
  @ApiOperation({ summary: 'Renovar licencia' })
  renovar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RenovarLicenciaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.licenciasService.renovar(id, dto, user.id);
  }
}
