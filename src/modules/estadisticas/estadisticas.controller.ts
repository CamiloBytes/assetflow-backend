import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiCookieAuth } from '@nestjs/swagger';
import { EstadisticasService } from './estadisticas.service';
import { FiltrosEstadisticasDto } from './dto/filtros-estadisticas.dto';
import { DashboardResponseDto } from './dto/dashboard-response.dto';
import { InventarioStatsResponseDto } from './dto/inventario-stats-response.dto';
import { SolicitudesStatsResponseDto } from './dto/solicitudes-stats-response.dto';
import { AsignacionesStatsResponseDto } from './dto/asignaciones-stats-response.dto';
import { GarantiasStatsResponseDto } from './dto/garantias-stats-response.dto';
import { EmpleadosInactivosStatsResponseDto } from './dto/empleados-inactivos-stats-response.dto';
import { FiltrosDiademasDto } from './dto/filtros-diademas.dto';
import { EstadisticasDiademasService } from './estadisticas-diademas.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { ActasStatsResponseDto } from './dto/actas-stats-response.dto';

@ApiTags('Estadísticas')
@ApiCookieAuth('aqi_access_token')
@Controller({ path: 'estadisticas', version: '1' })
export class EstadisticasController {
  constructor(
    private readonly estadisticasService: EstadisticasService,
    private readonly diademas: EstadisticasDiademasService,
  ) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Dashboard principal — resumen de todas las métricas clave en una sola llamada' })
  @ApiResponse({ status: 200, description: 'Resumen del dashboard', type: DashboardResponseDto })
  async dashboard(@Query() filtros: FiltrosEstadisticasDto) {
    return this.estadisticasService.dashboard(filtros);
  }

  @Get('inventario')
  @ApiOperation({ summary: 'Estadísticas de inventario por estado, tipo, categoría y valor total' })
  @ApiResponse({ status: 200, description: 'Desglose del inventario', type: InventarioStatsResponseDto })
  async inventario(@Query() filtros: FiltrosEstadisticasDto) {
    return this.estadisticasService.inventario(filtros);
  }

  @Get('solicitudes')
  @ApiOperation({ summary: 'Estadísticas de solicitudes de baja/descuento: conteos, tendencia, tiempo de resolución, detalle pendientes' })
  @ApiResponse({ status: 200, description: 'Estadísticas de solicitudes', type: SolicitudesStatsResponseDto })
  async solicitudes(@Query() filtros: FiltrosEstadisticasDto) {
    return this.estadisticasService.solicitudes(filtros);
  }

  @Get('asignaciones')
  @ApiOperation({ summary: 'Estadísticas de asignaciones: abiertas/cerradas, por área, duración promedio, tendencia' })
  @ApiResponse({ status: 200, description: 'Estadísticas de asignaciones', type: AsignacionesStatsResponseDto })
  async asignaciones(@Query() filtros: FiltrosEstadisticasDto) {
    return this.estadisticasService.asignaciones(filtros);
  }

  @Get('garantias')
  @ApiOperation({ summary: 'Garantías activas, próximas a vencer (30/60/90 días), por tipo de activo' })
  @ApiResponse({ status: 200, description: 'Estadísticas de garantías', type: GarantiasStatsResponseDto })
  async garantias(@Query() filtros: FiltrosEstadisticasDto) {
    return this.estadisticasService.garantias(filtros);
  }

  @Get('empleados-inactivos')
  @ApiOperation({ summary: 'Resumen de empleados inactivos con activos asignados pendientes' })
  @ApiResponse({ status: 200, description: 'Estadísticas de empleados inactivos', type: EmpleadosInactivosStatsResponseDto })
  async empleadosInactivos() {
    return this.estadisticasService.empleadosInactivos();
  }

  @Get('actas')
  @ApiOperation({ summary: 'Documentos (actas PDF) generados: por tipo/operación/periodo, tasa de éxito/error' })
  @ApiResponse({ status: 200, description: 'Estadísticas de actas generadas', type: ActasStatsResponseDto })
  async actas(@Query() filtros: FiltrosEstadisticasDto) {
    return this.estadisticasService.actas(filtros);
  }

  @Get('diademas/asignaciones-por-mes')
  @ApiOperation({ summary: 'Diademas asignadas por mes: promedio mensual y mes con más asignaciones. Filtro por sede (idSede)' })
  async diademasPorMes(@Query() filtros: FiltrosDiademasDto) {
    return this.diademas.asignacionesPorMes(filtros);
  }

  @Get('diademas/compras-recomendadas')
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI)
  @ApiOperation({ summary: 'Unidades y monto recomendado a pedir a compras el próximo mes y el próximo semestre' })
  async diademasCompras(@Query() filtros: FiltrosDiademasDto) {
    return this.diademas.comprasRecomendadas(filtros);
  }

  @Get('diademas/retirados-por-campana')
  @ApiOperation({ summary: 'Campañas con más colaboradores retirados que tuvieron diademas (y cuántas siguen sin devolver)' })
  async diademasRetirados(@Query() filtros: FiltrosDiademasDto) {
    return this.diademas.retiradosPorCampana(filtros);
  }
}
