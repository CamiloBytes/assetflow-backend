/**
 * Palabras clave para clasificar automáticamente la OBSERVACIÓN de una devolución de diadema.
 * Esto es intencionalmente un archivo de configuración aparte (no está "quemado" dentro de la
 * lógica de ClasificarObservacionService): se pueden agregar/quitar palabras aquí sin tocar el
 * resto del código. Cada palabra se compara ya normalizada (mayúsculas, sin tildes) contra el
 * texto normalizado de la observación.
 *
 * Orden de evaluación (ver ClasificarObservacionService): PERDIDA > DANO_FISICO > DESGASTE_USO.
 * Si el texto no calza con ninguna lista pero la diadema volvió "CON NOVEDAD", queda como DEFECTO.
 */

// Daño atribuible al uso/manejo del usuario -> potencialmente sujeto a descuento.
export const PALABRAS_DANO_FISICO: string[] = [
  'DANO FISICO',
  'DAÑO FISICO',
  'DANO OCASIONADO POR EL USUARIO',
  'CABLE PARTIDO',
  'CABLE ROTO',
  'DIADEMA QUEBRADA',
  'DIADEMA PARTIDA',
  'ALMOHADILLA ROTA',
  'ESTRUCTURA DANADA',
  'GOLPE',
  'ROTURA',
  'QUEBRADA',
  'QUEBRADO',
  'PARTIDA',
  'PARTIDO',
  'ROTA',
  'ROTO',
];

// Desgaste o falla producida por el uso normal / deterioro natural -> NO genera descuento.
export const PALABRAS_DESGASTE_USO: string[] = [
  'DESGASTE',
  'USO NORMAL',
  'DETERIORO NATURAL',
  'FALLA DEL EQUIPO',
  'FALLA TECNICA',
  'DEFECTO DE FABRICA',
  'VIDA UTIL',
  'INTERMITENCIA',
  'INTERMITENTE',
  'NO SE ESCUCHA',
  'NO SE ESCUCHAN',
  'NO LA ESCUCHAN',
  'NO LO ESCUCHAN',
  'NO LE ESCUCHAN',
  'RUIDO',
  'ESTATICA',
  'ECO',
  'MICROFONO NO FUNCIONA',
  'PROBLEMAS DE SONIDO',
  'FALLA DE SONIDO',
  'SONIDO INTERMITENTE',
  'SIN SONIDO',
  'NO RECONOCE',
];

// Extravío/robo -> se reporta aparte, no es "daño" del equipo devuelto (no hay equipo).
export const PALABRAS_PERDIDA: string[] = [
  'PERDIDA',
  'PÉRDIDA',
  'EXTRAVIO',
  'EXTRAVÍO',
  'NO SE ENCUENTRA',
  'NO APARECE',
  'ROBO',
  'HURTO',
];
