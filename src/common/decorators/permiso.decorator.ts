import { SetMetadata } from '@nestjs/common';

export const PERMISO_KEY = 'permiso';

/**
 * Uso: @Permiso('ASIGNACIONES_CREAR')
 * Exige una capacidad configurable por rol (tabla `rol_permisos`, editable por ADMIN_SISTEMA).
 * Cuando está presente reemplaza a `@Roles` en ese handler; `@Roles` queda como documentación del
 * valor por defecto.
 */
export const Permiso = (clave: string) => SetMetadata(PERMISO_KEY, clave);
