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
  @Roles(RolNombre.TECNICO, RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  create(@Body() dto: CreateSolicitudDto, @CurrentUser() user: AuthenticatedUser) {
    return this.solicitudesService.create(dto, user.id);
  }

  // Solo el Administrador de Activos de TI aprueba o rechaza
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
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
}
