import { Controller, Delete, HttpCode, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { ReservasActivoService } from './reservas-activo.service';

@ApiTags('Reservas de activos (bloqueo temporal al asignar)')
@Controller({ path: 'reservas-activo', version: '1' })
export class ReservasActivoController {
  constructor(private readonly reservas: ReservasActivoService) {}

  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ASIGNACIONES_CREAR')
  @Post(':idActivo')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Bloquear un activo 5 min mientras se asigna (repetir la llamada renueva el tiempo). 409 si otro lo tiene bloqueado.',
  })
  reservar(@Param('idActivo', ParseIntPipe) idActivo: number, @CurrentUser() user: AuthenticatedUser) {
    return this.reservas.reservar(idActivo, user.id);
  }

  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ASIGNACIONES_CREAR')
  @Delete(':idActivo')
  @ApiOperation({ summary: 'Liberar el bloqueo propio (al cancelar o cerrar el formulario de asignación)' })
  liberar(@Param('idActivo', ParseIntPipe) idActivo: number, @CurrentUser() user: AuthenticatedUser) {
    return this.reservas.liberar(idActivo, user.id);
  }
}
