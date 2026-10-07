import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateSolicitudDto } from './dto/create-solicitud.dto';
import { ResolverSolicitudDto } from './dto/resolver-solicitud.dto';
import { SolicitudesService } from './solicitudes.service';

@Controller({ path: 'solicitudes', version: '1' })
export class SolicitudesController {
  constructor(private readonly solicitudesService: SolicitudesService) {}

  // Técnicos crean solicitudes de baja/descuento
  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  create(@Body() dto: CreateSolicitudDto, @CurrentUser() user: AuthenticatedUser) {
    return this.solicitudesService.create(dto, user.id);
  }

  // TECNICO_II también puede VER esta cola (transparencia sobre lo que él mismo escaló y
  // espera la decisión final), aunque solo ADMIN_ACTIVOS_TI puede aprobar/rechazar en ella
  // (ver aprobar()/rechazar() más abajo, que siguen restringidos).
  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Get('pendientes')
  findPendientes() {
    return this.solicitudesService.findPendientes();
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Patch(':id/aprobar')
  aprobar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.solicitudesService.aprobar(id, user.id, dto);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Patch(':id/rechazar')
  rechazar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.solicitudesService.rechazar(id, user.id, dto);
  }

  // --- Aprobación de primer nivel (TECNICO_II): solo Solicitudes generadas por una devolución ---

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Get('pendientes-nivel1')
  findPendientesNivel1() {
    return this.solicitudesService.findPendientesNivel1();
  }

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Patch(':id/aprobar-nivel1')
  aprobarNivel1(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.solicitudesService.aprobarNivel1(id, user.id, dto);
  }

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Patch(':id/rechazar-nivel1')
  rechazarNivel1(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.solicitudesService.rechazarNivel1(id, user.id, dto);
  }
}
