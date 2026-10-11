import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { paginarArreglo } from '../../common/pagination/paginacion.util';
import { paginarListas } from '../../common/pagination/paginar-listas.util';
import { LicenciasService } from './licencias.service';
import { ConsumoLicenciasService } from './consumo-licencias.service';
import { LicenciasCostosService } from './licencias-costos.service';
import { CreateLicenciaDto } from './dto/create-licencia.dto';
import { UpdateLicenciaDto } from './dto/update-licencia.dto';
import { ListarLicenciasQueryDto } from './dto/listar-licencias-query.dto';
import { ProximasVencerQueryDto } from './dto/proximas-vencer-query.dto';
import { CostosQueryDto } from './dto/costos-query.dto';
import { CambiarEstadoLicenciaDto } from './dto/cambiar-estado-licencia.dto';
import { CreateConsumoLicenciaDto } from './dto/create-consumo-licencia.dto';
import { UpdateConsumoLicenciaDto } from './dto/update-consumo-licencia.dto';
import { ListarConsumosQueryDto } from './dto/listar-consumos-query.dto';
import { RenovarLicenciaDto } from './dto/renovar-licencia.dto';

const ROLES_LECTURA = [
  RolNombre.ADMIN_SISTEMA,
  RolNombre.ADMIN_ACTIVOS_TI,
  RolNombre.TECNICO,
  RolNombre.TECNICO_II,
  RolNombre.INVITADO,
];
const ROLES_ESCRITURA = [RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA];

@ApiTags('Licencias')
@Controller({ path: 'licencias', version: '1' })
export class LicenciasController {
  constructor(
    private readonly licenciasService: LicenciasService,
    private readonly consumoLicenciasService: ConsumoLicenciasService,
    private readonly licenciasCostosService: LicenciasCostosService,
  ) {}

  // --- CRUD ---

  @Roles(...ROLES_ESCRITURA)
  @Permiso('LICENCIAS_GESTIONAR')
  @Post()
  @ApiOperation({ summary: 'Crear una nueva licencia' })
  create(@Body() dto: CreateLicenciaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.licenciasService.create(dto, user.id);
  }

  @Roles(...ROLES_LECTURA)
  @Get()
  @ApiOperation({ summary: 'Listar licencias' })
  findAll(@Query() query: ListarLicenciasQueryDto) {
    return this.licenciasService.findAll(query);
  }

  // --- Rutas estáticas: deben declararse antes de ':id' para no colisionar con él ---

  @Roles(...ROLES_LECTURA)
  @Get('estadisticas')
  @ApiOperation({ summary: 'Estadísticas de licencias (cantidades, vencimientos, costos)' })
  estadisticas() {
    return this.licenciasCostosService.estadisticas();
  }

  @Roles(...ROLES_LECTURA)
  @Get('proximas-vencer')
  @ApiOperation({ summary: 'Licencias próximas a vencer' })
  findProximasAVencer(@Query() query: ProximasVencerQueryDto) {
    return this.licenciasCostosService.findProximasAVencer(query);
  }

  @Roles(...ROLES_LECTURA)
  @Get('costos')
  @ApiOperation({ summary: 'Costos de licencias por campaña, área, producto, proveedor y periodo' })
  async findCostos(@Query() query: CostosQueryDto) {
    return paginarListas(await this.licenciasCostosService.findCostos(query), ['porCampana', 'porArea', 'porProducto', 'porProveedor'], query);
  }

  @Roles(...ROLES_LECTURA)
  @Get('campanas')
  @ApiOperation({ summary: 'Campañas con licencias asociadas, con su costo total' })
  async findCampanas(@Query() q: PaginacionQueryDto) {
    return paginarArreglo(await this.licenciasService.findCampanas(), q);
  }

  @Roles(...ROLES_LECTURA)
  @Get('areas')
  @ApiOperation({ summary: 'Áreas con licencias asociadas, con su costo total' })
  async findAreas(@Query() q: PaginacionQueryDto) {
    return paginarArreglo(await this.licenciasService.findAreas(), q);
  }

  @Roles(...ROLES_LECTURA)
  @Get(':id')
  @ApiOperation({ summary: 'Obtener licencia por ID (con consumos activos y renovaciones)' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.licenciasService.findOne(id);
  }

  @Roles(...ROLES_ESCRITURA)
  @Permiso('LICENCIAS_GESTIONAR')
  @Patch(':id')
  @ApiOperation({ summary: 'Actualizar licencia' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateLicenciaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.licenciasService.update(id, dto, user.id);
  }

  @Roles(...ROLES_ESCRITURA)
  @Permiso('LICENCIAS_GESTIONAR')
  @Patch(':id/estado')
  @ApiOperation({ summary: 'Cambiar estado manualmente (ACTIVA / SUSPENDIDA / CANCELADA)' })
  cambiarEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoLicenciaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.licenciasService.cambiarEstado(id, dto, user.id);
  }

  // --- Consumo ---

  @Roles(...ROLES_LECTURA)
  @Get(':id/consumo')
  @ApiOperation({ summary: 'Listar consumos de la licencia (activos e histórico liberado)' })
  listarConsumos(@Param('id', ParseIntPipe) id: number, @Query() query: ListarConsumosQueryDto) {
    return this.consumoLicenciasService.listar(id, query);
  }

  @Roles(...ROLES_ESCRITURA)
  @Permiso('LICENCIAS_GESTIONAR')
  @Post(':id/consumo')
  @ApiOperation({ summary: 'Registrar consumo de licencia (asignar a empleado)' })
  registrarConsumo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateConsumoLicenciaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.consumoLicenciasService.registrarConsumo(id, dto, user.id);
  }

  @Roles(...ROLES_ESCRITURA)
  @Permiso('LICENCIAS_GESTIONAR')
  @Patch(':id/consumo/:consumoId')
  @ApiOperation({ summary: 'Editar observaciones de un consumo' })
  actualizarConsumo(
    @Param('id', ParseIntPipe) id: number,
    @Param('consumoId', ParseIntPipe) consumoId: number,
    @Body() dto: UpdateConsumoLicenciaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.consumoLicenciasService.actualizarConsumo(id, consumoId, dto, user.id);
  }

  @Roles(...ROLES_ESCRITURA)
  @Permiso('LICENCIAS_GESTIONAR')
  @Delete(':id/consumo/:consumoId')
  @ApiOperation({ summary: 'Liberar consumo de licencia (desasignar de empleado)' })
  liberarConsumo(
    @Param('id', ParseIntPipe) id: number,
    @Param('consumoId', ParseIntPipe) consumoId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.consumoLicenciasService.liberarConsumo(id, consumoId, user.id);
  }

  // --- Renovación ---

  @Roles(...ROLES_ESCRITURA)
  @Permiso('LICENCIAS_GESTIONAR')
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
