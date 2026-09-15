import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { AsignacionesService } from './asignaciones.service';
import { CreateAsignacionDto } from './dto/create-asignacion.dto';
import { DevolucionDto } from './dto/devolucion.dto';

@Controller({ path: 'asignaciones', version: '1' })
export class AsignacionesController {
  constructor(private readonly asignacionesService: AsignacionesService) {}

  @Roles(RolNombre.TECNICO, RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  asignar(@Body() dto: CreateAsignacionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.asignacionesService.asignar(dto, user.id);
  }

  @Roles(RolNombre.TECNICO, RolNombre.ADMIN_ACTIVOS_TI)
  @Patch(':id/devolucion')
  devolver(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DevolucionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.asignacionesService.devolver(id, dto, user.id);
  }

  @Get('empleado/:idEmpleado/activas')
  findActivasPorEmpleado(@Param('idEmpleado', ParseIntPipe) idEmpleado: number) {
    return this.asignacionesService.findActivasPorEmpleado(idEmpleado);
  }
}
