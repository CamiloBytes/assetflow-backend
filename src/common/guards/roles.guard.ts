import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISO_KEY } from '../decorators/permiso.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { RolNombre } from '../enums/rol.enum';
import { PermisosService } from '../../modules/permisos/permisos.service';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permisos: PermisosService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest();
    const destinos = [context.getHandler(), context.getClass()];

    // Capacidad configurable por rol (tabla `rol_permisos`): tiene prioridad sobre @Roles.
    const permiso = this.reflector.getAllAndOverride<string>(PERMISO_KEY, destinos);
    if (permiso) {
      if (!user || !this.permisos.tiene(user.rol, permiso, user.id)) {
        throw new ForbiddenException('No tienes permisos para realizar esta acción');
      }
      return true;
    }

    const requiredRoles = this.reflector.getAllAndOverride<RolNombre[]>(ROLES_KEY, destinos);
    if (!requiredRoles || requiredRoles.length === 0) return true;

    if (!user || !requiredRoles.includes(user.rol)) {
      throw new ForbiddenException('No tienes permisos para realizar esta acción');
    }
    return true;
  }
}
