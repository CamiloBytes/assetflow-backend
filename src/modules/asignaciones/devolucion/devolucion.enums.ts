import { RolNombre } from '../../../common/enums/rol.enum';

/**
 * Falla principal de una unidad NO funcional. Vive solo como valor del JSON `checklistDevolucion`
 * (no es columna), por eso es un enum de TypeScript y no de Prisma: agregar una opción no exige
 * migración.
 */
export enum FallaFuncional {
  NO_REPRODUCE_AUDIO = 'NO_REPRODUCE_AUDIO',
  NO_FUNCIONA_MICROFONO = 'NO_FUNCIONA_MICROFONO',
  SIN_CONEXION = 'SIN_CONEXION',
  AUDIO_INTERMITENTE = 'AUDIO_INTERMITENTE',
  MICROFONO_INTERMITENTE = 'MICROFONO_INTERMITENTE',
  CABLE_CONECTOR_DEFECTUOSO = 'CABLE_CONECTOR_DEFECTUOSO',
  NO_ENCIENDE_NO_DETECTADA = 'NO_ENCIENDE_NO_DETECTADA',
  DANO_FISICO = 'DANO_FISICO',
  OTRA_FALLA = 'OTRA_FALLA',
}

/** Cómo se confirmó la identidad de una unidad cuya placa no es visible. */
export enum MetodoConfirmacionIdentidad {
  SERIAL = 'SERIAL',
  INSPECCION = 'INSPECCION',
  OTRO_METODO = 'OTRO_METODO',
}

/** Acciones que quedan abiertas después de procesar una devolución. */
export enum AccionPendiente {
  REGISTRAR_NUEVA_PLACA = 'REGISTRAR_NUEVA_PLACA',
  /** Llegó sin placa y no se pudo confirmar cuál unidad es: alguien debe validarlo. */
  VALIDAR_IDENTIDAD = 'VALIDAR_IDENTIDAD',
}

/**
 * Quién puede ejecutar cada acción pendiente. Es la fuente única: la usan el @Roles del endpoint,
 * la validación del servicio y el campo `permisosRequeridos` de la respuesta, de modo que el
 * frontend nunca tiene que adivinar qué mostrar.
 */
export const ROLES_POR_ACCION: Record<AccionPendiente, RolNombre[]> = {
  [AccionPendiente.REGISTRAR_NUEVA_PLACA]: [RolNombre.ADMIN_ACTIVOS_TI],
  [AccionPendiente.VALIDAR_IDENTIDAD]: [RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI],
};

/** Roles que pueden registrar/modificar una placa (replaquetado). TECNICO y TECNICO_II NO. */
export const ROLES_PLACA: RolNombre[] = ROLES_POR_ACCION[AccionPendiente.REGISTRAR_NUEVA_PLACA];

export function permisosRequeridos(acciones: AccionPendiente[]): Partial<Record<AccionPendiente, RolNombre[]>> {
  return Object.fromEntries(acciones.map((a) => [a, ROLES_POR_ACCION[a]]));
}
