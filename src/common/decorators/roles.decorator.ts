import { SetMetadata } from '@nestjs/common';
import { RolNombre } from '../enums/rol.enum';

export const ROLES_KEY = 'roles';

/**
 * Uso: @Roles(RolNombre.ADMIN_ACTIVOS_TI)
 * Se combina con RolesGuard para restringir el acceso a un endpoint por rol.
 */
export const Roles = (...roles: RolNombre[]) => SetMetadata(ROLES_KEY, roles);
