import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { Permiso } from '../decorators/permiso.decorator';
import { Roles } from '../decorators/roles.decorator';
import { RolNombre } from '../enums/rol.enum';
import { PermisosService } from '../../modules/permisos/permisos.service';

class Ctrl {
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTIVOS_CREAR')
  conPermiso() {}

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  soloRol() {}

  libre() {}
}

const ctx = (handler: () => void, rol?: string) =>
  ({
    getHandler: () => handler,
    getClass: () => Ctrl,
    switchToHttp: () => ({ getRequest: () => ({ user: rol ? { rol, id: 7 } : undefined }) }),
  }) as unknown as ExecutionContext;

describe('RolesGuard', () => {
  const tiene = jest.fn();
  const guard = new RolesGuard(new Reflector(), { tiene } as unknown as PermisosService);

  beforeEach(() => tiene.mockReset());

  it('con @Permiso decide por la capacidad del rol, no por @Roles', () => {
    tiene.mockReturnValue(true);
    expect(guard.canActivate(ctx(Ctrl.prototype.conPermiso, RolNombre.TECNICO))).toBe(true);
    expect(tiene).toHaveBeenCalledWith(RolNombre.TECNICO, 'ACTIVOS_CREAR', 7);
  });

  it('niega cuando el rol no tiene la capacidad (aunque @Roles lo permita)', () => {
    tiene.mockReturnValue(false);
    expect(() => guard.canActivate(ctx(Ctrl.prototype.conPermiso, RolNombre.ADMIN_ACTIVOS_TI))).toThrow(
      ForbiddenException,
    );
  });

  it('sin @Permiso sigue aplicando @Roles', () => {
    expect(guard.canActivate(ctx(Ctrl.prototype.soloRol, RolNombre.ADMIN_ACTIVOS_TI))).toBe(true);
    expect(() => guard.canActivate(ctx(Ctrl.prototype.soloRol, RolNombre.INVITADO))).toThrow(ForbiddenException);
  });

  it('sin decoradores deja pasar', () => {
    expect(guard.canActivate(ctx(Ctrl.prototype.libre, RolNombre.INVITADO))).toBe(true);
  });
});
