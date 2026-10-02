export enum RolNombre {
  ADMIN_SISTEMA = 'ADMIN_SISTEMA',
  ADMIN_ACTIVOS_TI = 'ADMIN_ACTIVOS_TI',
  TECNICO = 'TECNICO',
  // Mismos permisos operativos que TECNICO + aprobación de primer nivel de Solicitudes
  // (BAJA/DESCUENTO/REVISION) generadas automáticamente por una devolución irregular.
  TECNICO_II = 'TECNICO_II',
  INVITADO = 'INVITADO',
}

/** Cargo a mostrar en las actas (entrega/devolución) para quien firma como técnico, derivado del
 * rol del usuario autenticado — nunca un campo libre que el frontend pueda inventar. Ver
 * ActasGeneradorService.resolverIdentidadUsuario(). */
export const CARGO_POR_ROL: Record<RolNombre, string> = {
  [RolNombre.ADMIN_SISTEMA]: 'Administrador del Sistema',
  [RolNombre.ADMIN_ACTIVOS_TI]: 'Administrador de Activos TI',
  [RolNombre.TECNICO]: 'Técnico Nivel 1',
  [RolNombre.TECNICO_II]: 'Técnico Nivel 2',
  [RolNombre.INVITADO]: 'Invitado',
};
