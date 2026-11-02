import { Body, Controller, Get, Param, ParseEnumPipe, ParseIntPipe, Put } from '@nestjs/common';
import { ArrayUnique, IsArray, IsString } from 'class-validator';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { PermisosService } from './permisos.service';

class ActualizarPermisosDto {
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permisos!: string[];
}

@Controller({ path: 'permisos', version: '1' })
export class PermisosController {
  constructor(private readonly permisosService: PermisosService) {}

  /** Capacidades del rol de la sesión: el frontend las usa para mostrar u ocultar acciones. */
  @Get('mias')
  mias(@CurrentUser() user: AuthenticatedUser) {
    return { permisos: this.permisosService.delUsuario(user.rol, user.id) };
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Get()
  configuracion() {
    return this.permisosService.obtenerConfiguracion();
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Put('roles/:nombre')
  actualizar(
    @Param('nombre', new ParseEnumPipe(RolNombre)) nombre: RolNombre,
    @Body() dto: ActualizarPermisosDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permisosService.actualizarRol(nombre, dto.permisos, user.id);
  }

  /** Opciones del rol del usuario, marcadas según lo que ese usuario tiene hoy. */
  @Roles(RolNombre.ADMIN_SISTEMA)
  @Get('usuarios/:id')
  deUsuario(@Param('id', ParseIntPipe) id: number) {
    return this.permisosService.obtenerDeUsuario(id);
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Put('usuarios/:id')
  actualizarUsuario(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarPermisosDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permisosService.actualizarUsuario(id, dto.permisos, user.id);
  }
}
