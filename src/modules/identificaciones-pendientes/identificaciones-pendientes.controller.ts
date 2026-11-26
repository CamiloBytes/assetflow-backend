import { Body, Controller, Get, Param, ParseIntPipe, Patch, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { ListarIdentificacionesQueryDto, ResolverIdentificacionDto } from './dto/identificaciones-pendientes.dto';
import { IdentificacionesPendientesService } from './identificaciones-pendientes.service';

@ApiTags('Identificaciones pendientes')
@Controller({ path: 'identificaciones-pendientes', version: '1' })
export class IdentificacionesPendientesController {
  constructor(private readonly identificaciones: IdentificacionesPendientesService) {}

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('IDENTIFICACIONES_VER')
  @Get()
  @ApiOperation({ summary: 'Unidades que llegaron sin placa y no se pudieron identificar' })
  listar(@Query() query: ListarIdentificacionesQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.identificaciones.listar(query, user);
  }

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('IDENTIFICACIONES_VER')
  @Get(':id')
  @ApiOperation({ summary: 'Detalle con la evidencia recogida y los candidatos para comparar' })
  obtener(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) {
    return this.identificaciones.obtener(id, user);
  }

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('IDENTIFICACIONES_RESOLVER')
  @Patch(':id/confirmar')
  @ApiOperation({ summary: 'Confirmar que la unidad recibida es la que tenía asignada' })
  confirmar(@Param('id', ParseIntPipe) id: number, @Body() dto: ResolverIdentificacionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.identificaciones.confirmar(id, dto, user.id, user.rol);
  }

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('IDENTIFICACIONES_RESOLVER')
  @Patch(':id/descartar')
  @ApiOperation({ summary: 'Descartar que la unidad recibida sea la asignada' })
  descartar(@Param('id', ParseIntPipe) id: number, @Body() dto: ResolverIdentificacionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.identificaciones.descartar(id, dto, user.id, user.rol);
  }
}
