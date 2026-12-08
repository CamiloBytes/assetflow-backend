import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateSolicitudDto } from './dto/create-solicitud.dto';
import { ListarDescuentosQueryDto } from './dto/listar-descuentos.query.dto';
import { ListarHistorialSolicitudesQueryDto } from './dto/listar-historial-solicitudes.query.dto';
import { ResolverSolicitudDto } from './dto/resolver-solicitud.dto';
import { ReporteBajasSemanalService } from './reporte-bajas-semanal.service';
import { SolicitudesService } from './solicitudes.service';

@Controller({ path: 'solicitudes', version: '1' })
export class SolicitudesController {
  constructor(
    private readonly solicitudesService: SolicitudesService,
    private readonly reporteBajas: ReporteBajasSemanalService,
  ) {}

  // Dispara ahora el mismo reporte que sale solo los viernes (semana en curso): sirve para probar
  // la configuración del correo sin esperar al cron.
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI)
  @Post('reporte-bajas/enviar')
  enviarReporteBajas() {
    return this.reporteBajas.enviarReporteSemanal();
  }

  // Técnicos crean solicitudes de baja/descuento
  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('SOLICITUDES_CREAR')
  @Post()
  create(@Body() dto: CreateSolicitudDto, @CurrentUser() user: AuthenticatedUser) {
    return this.solicitudesService.create(dto, user.id);
  }

  // TECNICO_II también puede VER esta cola (transparencia sobre lo que él mismo escaló y
  // espera la decisión final), aunque solo ADMIN_ACTIVOS_TI puede aprobar/rechazar en ella
  // (ver aprobar()/rechazar() más abajo, que siguen restringidos).
  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('SOLICITUDES_VER_COLAS')
  @Get('pendientes')
  findPendientes(@Query() q: PaginacionQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.solicitudesService.findPendientes(q, user);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('SOLICITUDES_VER_HISTORIAL')
  @Get('historial')
  findHistorial(@Query() filtros: ListarHistorialSolicitudesQueryDto) {
    return this.solicitudesService.findHistorial(filtros);
  }

  @Roles(RolNombre.TECNICO)
  @Permiso('DESCUENTOS_VER_HISTORIAL')
  @Get('descuentos')
  listarDescuentos(@Query() filtros: ListarDescuentosQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.solicitudesService.listarDescuentos(filtros, user);
  }

  @Roles(RolNombre.TECNICO)
  @Permiso('DESCUENTOS_VER_HISTORIAL')
  @Get('descuentos/:id')
  detalleDescuento(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) {
    return this.solicitudesService.detalleDescuento(id, user);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('SOLICITUDES_APROBAR_FINAL')
  @Patch(':id/aprobar')
  aprobar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.solicitudesService.aprobar(id, user.id, dto);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('SOLICITUDES_APROBAR_FINAL')
  @Patch(':id/rechazar')
  rechazar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.solicitudesService.rechazar(id, user.id, dto);
  }

  // --- Primer nivel: cola y decisión exclusivas de TECNICO_II; el Administrador de Activos solo recibe lo ya aprobado ---

  @Roles(RolNombre.TECNICO_II)
  @Permiso('SOLICITUDES_APROBAR_NIVEL1')
  @Get('pendientes-nivel1')
  findPendientesNivel1(@Query() q: PaginacionQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.solicitudesService.findPendientesNivel1(q, user);
  }

  @Roles(RolNombre.TECNICO_II)
  @Permiso('SOLICITUDES_APROBAR_NIVEL1')
  @Patch(':id/aprobar-nivel1')
  aprobarNivel1(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.solicitudesService.aprobarNivel1(id, user.id, dto, user.rol);
  }

  @Roles(RolNombre.TECNICO_II)
  @Permiso('SOLICITUDES_APROBAR_NIVEL1')
  @Patch(':id/rechazar-nivel1')
  rechazarNivel1(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.solicitudesService.rechazarNivel1(id, user.id, dto, user.rol);
  }
}
