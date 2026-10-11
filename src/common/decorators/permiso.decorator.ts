import { SetMetadata } from '@nestjs/common';

export const PERMISO_KEY = 'permiso';

/** Exige una capacidad configurable por rol (`rol_permisos`); en ese handler reemplaza a `@Roles`. */
export const Permiso = (clave: string) => SetMetadata(PERMISO_KEY, clave);
