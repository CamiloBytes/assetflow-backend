import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { InventarioAccesoService } from '../permisos/inventario-acceso.service';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiCookieAuth } from '@nestjs/swagger';
import { EstadisticasService } from './estadisticas.service';
import { FiltrosEstadisticasDto } from './dto/filtros-estadisticas.dto';
import { DashboardResponseDto } from './dto/dashboard-response.dto';
import { InventarioStatsResponseDto } from './dto/inventario-stats-response.dto';
import { SolicitudesStatsResponseDto } from './dto/solicitudes-stats-response.dto';
import { AsignacionesStatsResponseDto } from './dto/asignaciones-stats-response.dto';
import { GarantiasStatsResponseDto } from './dto/garantias-stats-response.dto';
import { EmpleadosInactivosStatsResponseDto } from './dto/empleados-inactivos-stats-response.dto';
import { paginarListas } from '../../common/pagination/paginar-listas.util';
import { FiltrosCategoriaDto } from './dto/filtros-categoria.dto';
import { EstadisticasActivosService } from './estadisticas-activos.service';
import { CategoriaEstadisticaService } from './categoria-estadistica.service';
import { CATEGORIA_DIADEMA_ID } from '../../common/constants/categorias-activo.constant';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { ActasStatsResponseDto } from './dto/actas-stats-response.dto';

@ApiTags('Estadísticas')
@ApiCookieAuth('aqi_access_token')
@Controller({ path: 'estadisticas', version: '1' })
export class EstadisticasController {
  constructor(
    private readonly estadisticasService: EstadisticasService,
    private readonly activos: EstadisticasActivosService,
    private readonly categorias: CategoriaEstadisticaService,
    private readonly acceso: InventarioAccesoService,
  ) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Dashboard principal — resumen de todas las métricas clave en una sola llamada' })
  @ApiResponse({ status: 200, description: 'Resumen del dashboard', type: DashboardResponseDto })
  async dashboard(@Query() filtros: FiltrosEstadisticasDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return this.estadisticasService.dashboard(filtros);
  }

  @Get('inventario')
  @ApiOperation({ summary: 'Estadísticas de inventario por estado, tipo, categoría y valor total' })
  @ApiResponse({ status: 200, description: 'Desglose del inventario', type: InventarioStatsResponseDto })
  async inventario(@Query() filtros: FiltrosEstadisticasDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return paginarListas(await this.estadisticasService.inventario(filtros), ['porTipoActivo', 'porCategoria'], filtros);
  }

  @Get('solicitudes')
  @ApiOperation({ summary: 'Estadísticas de solicitudes de baja/descuento: conteos, tendencia, tiempo de resolución, detalle pendientes' })
  @ApiResponse({ status: 200, description: 'Estadísticas de solicitudes', type: SolicitudesStatsResponseDto })
  async solicitudes(@Query() filtros: FiltrosEstadisticasDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return paginarListas(await this.estadisticasService.solicitudes(filtros), ['detallePendientes'], filtros);
  }

  @Get('asignaciones')
  @ApiOperation({ summary: 'Estadísticas de asignaciones: abiertas/cerradas, por área, duración promedio, tendencia' })
  @ApiResponse({ status: 200, description: 'Estadísticas de asignaciones', type: AsignacionesStatsResponseDto })
  async asignaciones(@Query() filtros: FiltrosEstadisticasDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return paginarListas(await this.estadisticasService.asignaciones(filtros), ['porArea'], filtros);
  }

  @Get('garantias')
  @ApiOperation({ summary: 'Garantías activas, próximas a vencer (30/60/90 días), por tipo de activo' })
  @ApiResponse({ status: 200, description: 'Estadísticas de garantías', type: GarantiasStatsResponseDto })
  async garantias(@Query() filtros: FiltrosEstadisticasDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return paginarListas(await this.estadisticasService.garantias(filtros), ['porTipoActivo', 'proximasAVencer'], filtros);
  }

  @Get('empleados-inactivos')
  @ApiOperation({ summary: 'Resumen de empleados inactivos con activos asignados pendientes' })
  @ApiResponse({ status: 200, description: 'Estadísticas de empleados inactivos', type: EmpleadosInactivosStatsResponseDto })
  async empleadosInactivos(@Query() filtros: FiltrosEstadisticasDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return paginarListas(await this.estadisticasService.empleadosInactivos(filtros), ['porArea', 'casosCriticos'], filtros);
  }

  @Get('actas')
  @ApiOperation({ summary: 'Documentos (actas PDF) generados: por tipo/operación/periodo, tasa de éxito/error' })
  @ApiResponse({ status: 200, description: 'Estadísticas de actas generadas', type: ActasStatsResponseDto })
  async actas(@Query() filtros: FiltrosEstadisticasDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return paginarListas(await this.estadisticasService.actas(filtros), ['porSede'], filtros);
  }

  // `:categoria` = id o nombre ("1", "diademas", "pc"...), resuelto contra `categorias_activo`.

  @Get('activos/categorias')
  @ApiOperation({ summary: 'Categorías de activos disponibles para las estadísticas (clave para usar en la URL)' })
  async categoriasDisponibles() {
    return this.categorias.listar();
  }

  @Get('activos/:categoria/asignaciones-por-mes')
  @ApiOperation({ summary: 'Asignaciones por mes de una categoría: promedio mensual y mes pico. Filtro por sede (idSede)' })
  async activosPorMes(@Param('categoria') categoria: string, @Query() filtros: FiltrosCategoriaDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return this.activos.asignacionesPorMes(await this.categorias.resolver(categoria), filtros);
  }

  @Get('activos/:categoria/compras-recomendadas')
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.INVITADO)
  @ApiOperation({ summary: 'Unidades y monto recomendado a pedir a compras el próximo mes y semestre (por categoría)' })
  async activosCompras(@Param('categoria') categoria: string, @Query() filtros: FiltrosCategoriaDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return this.activos.comprasRecomendadas(await this.categorias.resolver(categoria), filtros);
  }

  @Get('activos/:categoria/retirados-por-campana')
  @ApiOperation({ summary: 'Campañas con más colaboradores retirados que tuvieron activos de la categoría' })
  async activosRetirados(@Param('categoria') categoria: string, @Query() filtros: FiltrosCategoriaDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return paginarListas(await this.activos.retiradosPorCampana(await this.categorias.resolver(categoria), filtros), ['campanas'], filtros);
  }

  // Alias de /activos/diademas/*.
  @Get('diademas/asignaciones-por-mes')
  @ApiOperation({ summary: 'Alias de activos/diademas/asignaciones-por-mes', deprecated: true })
  async diademasPorMes(@Query() filtros: FiltrosCategoriaDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return this.activosPorMes(String(CATEGORIA_DIADEMA_ID), filtros, user);
  }

  @Get('diademas/compras-recomendadas')
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.INVITADO)
  @ApiOperation({ summary: 'Alias de activos/diademas/compras-recomendadas', deprecated: true })
  async diademasCompras(@Query() filtros: FiltrosCategoriaDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return this.activosCompras(String(CATEGORIA_DIADEMA_ID), filtros, user);
  }

  @Get('diademas/retirados-por-campana')
  @ApiOperation({ summary: 'Alias de activos/diademas/retirados-por-campana', deprecated: true })
  async diademasRetirados(@Query() filtros: FiltrosCategoriaDto, @CurrentUser() user: AuthenticatedUser) {
    filtros = await this.acceso.estadisticas(filtros, user);
    return this.activosRetirados(String(CATEGORIA_DIADEMA_ID), filtros, user);
  }
}
