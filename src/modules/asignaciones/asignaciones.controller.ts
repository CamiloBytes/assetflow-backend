import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { AsignacionesService } from './asignaciones.service';
import { CreateAsignacionDto } from './dto/create-asignacion.dto';
import { DevolucionDto } from './dto/devolucion.dto';

@ApiTags('Asignaciones')
@Controller({ path: 'asignaciones', version: '1' })
export class AsignacionesController {
  constructor(private readonly asignacionesService: AsignacionesService) {}

  @Roles(RolNombre.TECNICO, RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  @ApiOperation({ summary: 'Asignar un activo a un empleado' })
  @ApiResponse({ status: 201, description: 'Activo asignado correctamente' })
  @ApiResponse({ status: 400, description: 'Activo no disponible, empleado inactivo u otra violación de regla de negocio' })
  @ApiResponse({ status: 404, description: 'Activo o empleado no encontrado' })
  asignar(@Body() dto: CreateAsignacionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.asignacionesService.asignar(dto, user.id);
  }

  @Roles(RolNombre.TECNICO, RolNombre.ADMIN_ACTIVOS_TI)
  @Patch(':id/devolucion')
  @ApiOperation({ summary: 'Devolver un activo asignado' })
  @ApiResponse({ status: 200, description: 'Devolución registrada correctamente' })
  @ApiResponse({ status: 400, description: 'La asignación ya fue devuelta previamente' })
  @ApiResponse({ status: 404, description: 'Asignación no encontrada' })
  devolver(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DevolucionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.asignacionesService.devolver(id, dto, user.id);
  }

  @Get('empleado/:idEmpleado/activas')
  @ApiOperation({ summary: 'Obtener asignaciones activas de un empleado' })
  findActivasPorEmpleado(@Param('idEmpleado', ParseIntPipe) idEmpleado: number) {
    return this.asignacionesService.findActivasPorEmpleado(idEmpleado);
  }
}
