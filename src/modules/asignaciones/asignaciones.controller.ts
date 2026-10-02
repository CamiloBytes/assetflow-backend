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

  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  @ApiOperation({ summary: 'Asignar un activo a un empleado (normal o temporal)' })
  @ApiResponse({ status: 201, description: 'Activo asignado correctamente' })
  @ApiResponse({ status: 400, description: 'Violación de regla de negocio' })
  @ApiResponse({ status: 404, description: 'Activo o empleado no encontrado' })
  asignar(@Body() dto: CreateAsignacionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.asignacionesService.asignar(dto, user.id);
  }

  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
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
    return this.asignacionesService.devolver(id, dto, user.id, user.rol as RolNombre);
  }

  @Get('empleado/:idEmpleado/activas')
  @ApiOperation({ summary: 'Obtener asignaciones activas de un empleado' })
  findActivasPorEmpleado(@Param('idEmpleado', ParseIntPipe) idEmpleado: number) {
    return this.asignacionesService.findActivasPorEmpleado(idEmpleado);
  }

  // --- Aprobaciones de asignaciones temporales ---

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Get('pendientes-aprobacion')
  @ApiOperation({ summary: 'Listar asignaciones temporales pendientes de aprobación' })
  @ApiResponse({ status: 200, description: 'Lista de asignaciones pendientes' })
  findPendientesAprobacion() {
    return this.asignacionesService.findPendientesAprobacion();
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Patch(':id/aprobar')
  @ApiOperation({ summary: 'Aprobar asignación temporal → convertir a permanente' })
  @ApiResponse({ status: 200, description: 'Asignación aprobada' })
  @ApiResponse({ status: 400, description: 'No está pendiente de aprobación' })
  @ApiResponse({ status: 404, description: 'Asignación no encontrada' })
  aprobar(
    @Param('id', ParseIntPipe) id: number,
    @Body('observacionesAprobacion') observaciones: string | undefined,
    @Body('regenerarActa') regenerarActa: boolean | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.asignacionesService.aprobar(id, user.id, observaciones, regenerarActa);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Patch(':id/rechazar')
  @ApiOperation({ summary: 'Rechazar asignación temporal (vuelve a estado ASIGNADO)' })
  @ApiResponse({ status: 200, description: 'Asignación rechazada' })
  @ApiResponse({ status: 400, description: 'No está pendiente o falta observación' })
  @ApiResponse({ status: 404, description: 'Asignación no encontrada' })
  rechazar(
    @Param('id', ParseIntPipe) id: number,
    @Body('observacionesRechazo') observaciones: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.asignacionesService.rechazar(id, user.id, observaciones);
  }
}
