import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { paginarOpcional } from '../../common/pagination/paginacion.util';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { AsignacionesService } from './asignaciones.service';
import { CreateAsignacionDto } from './dto/create-asignacion.dto';
import { CambioDiademaDto } from './dto/cambio-diadema.dto';
import { DevolucionDto } from './dto/devolucion.dto';
import { RegistrarPlacaDto } from './dto/registrar-placa.dto';
import { ROLES_PLACA } from './devolucion/devolucion.enums';

@ApiTags('Asignaciones')
@Controller({ path: 'asignaciones', version: '1' })
export class AsignacionesController {
  constructor(private readonly asignacionesService: AsignacionesService) {}

  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ASIGNACIONES_CREAR')
  @Post()
  @ApiOperation({ summary: 'Asignar un activo a un empleado (normal o temporal)' })
  @ApiResponse({ status: 201, description: 'Activo asignado correctamente' })
  @ApiResponse({ status: 400, description: 'Violación de regla de negocio' })
  @ApiResponse({ status: 404, description: 'Activo o empleado no encontrado' })
  asignar(@Body() dto: CreateAsignacionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.asignacionesService.asignar(dto, user.id);
  }

  // Estática: debe ir antes de las rutas con ':id'.
  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ASIGNACIONES_DEVOLVER')
  @Get('devolucion/preguntas')
  @ApiOperation({
    summary: 'Cuestionario de inspección de la devolución',
    description:
      'Preguntas, opciones y condiciones de visibilidad. El frontend solo las representa: las reglas ' +
      '(qué es obligatorio, qué no aplica, quién puede responder) las valida el backend.',
  })
  preguntasDevolucion() {
    return this.asignacionesService.obtenerPreguntasDevolucion();
  }

  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ASIGNACIONES_DEVOLVER')
  @Patch(':id/devolucion')
  @ApiOperation({
    summary: 'Devolver un activo asignado (cuestionario de inspección)',
    description:
      'Recibe las RESPUESTAS de la inspección; el backend calcula el resultado, el estado final y las ' +
      'observaciones. No acepta resultado ni clasificación: si se envían, responde 400. ' +
      'Registrar una placa nueva (nuevaPlaca) es exclusivo de ADMIN_ACTIVOS_TI (403 para los demás).',
  })
  @ApiResponse({ status: 200, description: 'Devolución registrada: resultado, estadoFinal, observacionesGeneradas, accionesPendientes' })
  @ApiResponse({ status: 400, description: 'Inspección incompleta o inconsistente, o la asignación ya fue devuelta' })
  @ApiResponse({ status: 403, description: 'Intento de registrar una placa sin ser ADMIN_ACTIVOS_TI' })
  @ApiResponse({ status: 404, description: 'Asignación no encontrada' })
  devolver(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DevolucionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.asignacionesService.devolver(id, dto, user.id, user.rol as RolNombre);
  }

  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Get(':id/devolucion')
  @ApiOperation({
    summary: 'Informe consolidado de una devolución',
    description: 'Respuestas de la inspección, resultado, estado final, placa anterior/nueva y quién la cambió.',
  })
  @ApiResponse({ status: 404, description: 'Asignación no encontrada' })
  informeDevolucion(@Param('id', ParseIntPipe) id: number) {
    return this.asignacionesService.obtenerInformeDevolucion(id);
  }

  // Los roles salen de ROLES_PLACA (fuente única de "quién puede tocar una placa").
  @Roles(...ROLES_PLACA)
  @Patch(':id/replaquetear')
  @ApiOperation({
    summary: 'Registrar la placa nueva de una devolución pendiente de replaquetado',
    description: 'Solo ADMIN_ACTIVOS_TI. La unidad pasa a DISPONIBLE y queda registrado quién y cuándo.',
  })
  @ApiResponse({ status: 200, description: 'Replaquetado registrado; devuelve el informe actualizado' })
  @ApiResponse({ status: 400, description: 'La devolución no está pendiente de replaquetado o la placa ya existe' })
  @ApiResponse({ status: 403, description: 'El rol no puede registrar placas' })
  replaquetear(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RegistrarPlacaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.asignacionesService.registrarNuevaPlaca(id, dto.nuevaPlaca, user.id, user.rol as RolNombre);
  }

  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ASIGNACIONES_DEVOLVER')
  @Post(':id/cambio')
  @ApiOperation({
    summary: 'Cambiar la unidad asignada por otra (tipoMovimiento = CAMBIO)',
    description:
      'La unidad que sale pasa por el mismo cuestionario de inspección que una devolución (campo "devolucion"). Devuelve la unidad actual y entrega otra en el MISMO movimiento: ambas filas de historial y ' +
      'ambas actas comparten codigoOperacion, de modo que un cambio nunca queda registrado como una ' +
      'devolución más una entrega independientes.',
  })
  @ApiResponse({ status: 201, description: 'Cambio registrado correctamente' })
  @ApiResponse({ status: 400, description: 'El activo a entregar no está disponible o es de otra categoría' })
  @ApiResponse({ status: 404, description: 'Asignación o activo no encontrado' })
  cambiar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambioDiademaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.asignacionesService.cambiar(id, dto, user.id, user.rol as RolNombre);
  }

  @Get('empleado/:idEmpleado/activas')
  @ApiOperation({ summary: 'Obtener asignaciones activas de un empleado' })
  async findActivasPorEmpleado(@Param('idEmpleado', ParseIntPipe) idEmpleado: number, @Query() q: PaginacionQueryDto) {
    return paginarOpcional(await this.asignacionesService.findActivasPorEmpleado(idEmpleado), q);
  }

  // --- Aprobaciones de asignaciones temporales ---

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('ASIGNACIONES_APROBAR_TEMPORAL')
  @Get('pendientes-aprobacion')
  @ApiOperation({ summary: 'Listar asignaciones temporales pendientes de aprobación' })
  @ApiResponse({ status: 200, description: 'Lista de asignaciones pendientes' })
  findPendientesAprobacion(@Query() q: PaginacionQueryDto) {
    return this.asignacionesService.findPendientesAprobacion(q);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('ASIGNACIONES_APROBAR_TEMPORAL')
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
  @Permiso('ASIGNACIONES_APROBAR_TEMPORAL')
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
