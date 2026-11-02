import { TipoAfectacion } from '@prisma/client';
import { RolNombre } from '../../../common/enums/rol.enum';
import { FallaFuncional, MetodoConfirmacionIdentidad, ROLES_PLACA } from './devolucion.enums';

/**
 * Cuestionario de inspección de una devolución, declarado como DATOS.
 *
 * Es la fuente única de las reglas de "qué se pregunta y cuándo": el mismo árbol (a) se publica en
 * GET /asignaciones/devolucion/preguntas para que el frontend lo pinte sin duplicar lógica y (b) lo
 * recorre normalizarRespuestasDevolucion() para exigir las respuestas obligatorias y rechazar las
 * que no aplican. Si se agrega una pregunta aquí, validación y documentación cambian juntas.
 */

export type TipoPregunta = 'BOOLEAN' | 'ENUM' | 'ENUM_MULTI' | 'TEXTO';

/** Condición sobre las respuestas ya dadas. Exactamente una de las tres claves de comparación. */
export interface Condicion {
  campo: string;
  /** El valor de la respuesta es exactamente este. */
  es?: boolean | string;
  /** La respuesta es distinta de este valor (una respuesta ausente también cumple). */
  noEs?: boolean | string;
  /** La respuesta es una lista que contiene este valor. */
  incluye?: string;
}

export interface Opcion {
  valor: string | boolean;
  etiqueta: string;
}

export interface Pregunta {
  /** Nombre del campo en el cuerpo de PATCH /asignaciones/:id/devolucion. */
  id: string;
  texto: string;
  tipo: TipoPregunta;
  opciones?: Opcion[];
  /**
   * Forma normal disyuntiva: la pregunta aplica si se cumple TODAS las condiciones de AL MENOS UNO
   * de los grupos. Vacío = aplica siempre.
   */
  visibleSi: Condicion[][];
  /** Cuando aplica, debe responderse. Si es false, es opcional aun aplicando. */
  obligatoria: boolean;
  /** Si está presente, solo estos roles pueden responderla (el backend responde 403 al resto). */
  soloRoles?: RolNombre[];
}

const SI_NO: Opcion[] = [
  { valor: true, etiqueta: 'Sí' },
  { valor: false, etiqueta: 'No' },
];

// Etiquetas legibles compartidas con las observaciones y el acta (una sola redacción por valor).
export const ETIQUETA_TIPO_DANIO: Record<TipoAfectacion, string> = {
  CARCASA_ROTA: 'Carcasa rota',
  DIADEMA_ROTA: 'Diadema estructuralmente dañada',
  CABLE_DETERIORADO: 'Cable deteriorado',
  CONECTOR_DANADO: 'Conector dañado',
  ALMOHADILLAS_DETERIORADAS: 'Almohadillas deterioradas',
  MICROFONO_DANADO: 'Micrófono físicamente dañado',
  OTRO: 'Otro',
};

export const ETIQUETA_FALLA: Record<FallaFuncional, string> = {
  NO_REPRODUCE_AUDIO: 'No reproduce audio',
  NO_FUNCIONA_MICROFONO: 'No funciona el micrófono',
  SIN_CONEXION: 'No tiene conexión',
  AUDIO_INTERMITENTE: 'Audio intermitente',
  MICROFONO_INTERMITENTE: 'Micrófono intermitente',
  CABLE_CONECTOR_DEFECTUOSO: 'Cable/conector defectuoso',
  NO_ENCIENDE_NO_DETECTADA: 'No enciende / no es detectada',
  DANO_FISICO: 'Daño físico',
  OTRA_FALLA: 'Otra falla',
};

export const ETIQUETA_METODO: Record<MetodoConfirmacionIdentidad, string> = {
  SERIAL: 'Serial',
  INSPECCION: 'Inspección',
  OTRO_METODO: 'Otro método autorizado',
};

function opciones<T extends string>(etiquetas: Record<T, string>): Opcion[] {
  return (Object.keys(etiquetas) as T[]).map((valor) => ({ valor, etiqueta: etiquetas[valor] }));
}

export const PREGUNTAS_DEVOLUCION: Pregunta[] = [
  {
    id: 'funcional',
    texto: '¿La diadema es funcional?',
    tipo: 'BOOLEAN',
    opciones: SI_NO,
    visibleSi: [],
    obligatoria: true,
  },

  // --- Rama funcional ---
  {
    id: 'danioFisico',
    texto: '¿La diadema presenta daño físico?',
    tipo: 'BOOLEAN',
    opciones: SI_NO,
    visibleSi: [[{ campo: 'funcional', es: true }]],
    obligatoria: true,
  },
  {
    id: 'tiposDanio',
    texto: '¿Qué tipo de daño físico presenta? (una o varias)',
    tipo: 'ENUM_MULTI',
    opciones: opciones(ETIQUETA_TIPO_DANIO),
    visibleSi: [
      [
        { campo: 'funcional', es: true },
        { campo: 'danioFisico', es: true },
      ],
      // En la rama NO funcional, "Daño físico" como falla principal también obliga a precisarlo.
      [{ campo: 'fallasPrincipales', incluye: FallaFuncional.DANO_FISICO }],
    ],
    obligatoria: true,
  },
  {
    id: 'observacionDanio',
    texto: 'Describe el daño ("Otro")',
    tipo: 'TEXTO',
    visibleSi: [
      [
        { campo: 'funcional', es: true },
        { campo: 'danioFisico', es: true },
        { campo: 'tiposDanio', incluye: TipoAfectacion.OTRO },
      ],
      [
        { campo: 'fallasPrincipales', incluye: FallaFuncional.DANO_FISICO },
        { campo: 'tiposDanio', incluye: TipoAfectacion.OTRO },
      ],
    ],
    obligatoria: true,
  },
  {
    id: 'afectaFuncionamiento',
    texto: '¿El daño afecta el funcionamiento de la diadema?',
    tipo: 'BOOLEAN',
    opciones: SI_NO,
    visibleSi: [
      [
        { campo: 'funcional', es: true },
        { campo: 'danioFisico', es: true },
      ],
    ],
    obligatoria: true,
  },

  // --- Rama NO funcional ---
  {
    id: 'fallasPrincipales',
    texto: '¿Cuál es la falla principal? (una o varias)',
    tipo: 'ENUM_MULTI',
    opciones: opciones(ETIQUETA_FALLA),
    visibleSi: [[{ campo: 'funcional', es: false }]],
    obligatoria: true,
  },
  {
    id: 'descripcionFalla',
    texto: 'Describe la falla ("Otra falla")',
    tipo: 'TEXTO',
    visibleSi: [[{ campo: 'fallasPrincipales', incluye: FallaFuncional.OTRA_FALLA }]],
    obligatoria: true,
  },
  {
    id: 'defectoFabricante',
    texto: '¿El problema es un defecto de fábrica?',
    tipo: 'BOOLEAN',
    opciones: SI_NO,
    // También cuando un daño físico "funcional" afecta el funcionamiento: la unidad deja de servir.
    visibleSi: [[{ campo: 'funcional', es: false }], [{ campo: 'afectaFuncionamiento', es: true }]],
    // Opcional: sin respuesta se asume que NO hay defecto de fábrica (no entra en garantía).
    obligatoria: false,
  },

  // --- Identificación ---
  {
    id: 'placaVisible',
    texto: '¿La placa de identificación es visible?',
    tipo: 'BOOLEAN',
    opciones: SI_NO,
    visibleSi: [],
    obligatoria: true,
  },
  {
    id: 'numeroPlaca',
    texto: 'Número de la placa recibida',
    tipo: 'TEXTO',
    visibleSi: [[{ campo: 'placaVisible', es: true }]],
    obligatoria: true,
  },
  {
    id: 'identidadConfirmada',
    texto: '¿Puedes confirmar la identidad de la diadema por otro medio?',
    tipo: 'BOOLEAN',
    opciones: SI_NO,
    visibleSi: [[{ campo: 'placaVisible', es: false }]],
    obligatoria: true,
  },
  {
    id: 'metodoConfirmacion',
    texto: '¿Con qué método se confirmó la identidad?',
    tipo: 'ENUM',
    opciones: opciones(ETIQUETA_METODO),
    visibleSi: [[{ campo: 'identidadConfirmada', es: true }]],
    obligatoria: true,
  },
  {
    id: 'observacionMetodo',
    texto: 'Describe el método de confirmación',
    tipo: 'TEXTO',
    visibleSi: [[{ campo: 'metodoConfirmacion', es: MetodoConfirmacionIdentidad.OTRO_METODO }]],
    obligatoria: true,
  },
  {
    id: 'serialRecibido',
    texto: 'Serial de la unidad recibida',
    tipo: 'TEXTO',
    visibleSi: [[{ campo: 'metodoConfirmacion', es: MetodoConfirmacionIdentidad.SERIAL }]],
    obligatoria: true,
  },
  {
    id: 'descripcionUnidadRecibida',
    texto: 'Describe la unidad que llegó (marca, modelo, color, señas particulares)',
    tipo: 'TEXTO',
    visibleSi: [
      [
        { campo: 'placaVisible', es: false },
        { campo: 'identidadConfirmada', es: false },
      ],
    ],
    obligatoria: true,
  },
  {
    id: 'serialObservado',
    texto: 'Serial visible de la unidad, si lo tiene (opcional)',
    tipo: 'TEXTO',
    visibleSi: [
      [
        { campo: 'placaVisible', es: false },
        { campo: 'identidadConfirmada', es: false },
      ],
    ],
    obligatoria: false,
  },
  {
    id: 'nuevaPlaca',
    texto: 'Nueva placa (replaquetado)',
    tipo: 'TEXTO',
    // Solo tiene sentido cuando la unidad queda disponible tras replaquetarla: sin placa visible,
    // identidad confirmada y funcional (un daño que afecta el funcionamiento no se replaquetea).
    visibleSi: [
      [
        { campo: 'placaVisible', es: false },
        { campo: 'identidadConfirmada', es: true },
        { campo: 'funcional', es: true },
        { campo: 'afectaFuncionamiento', noEs: true },
      ],
    ],
    // Opcional: si no llega, la devolución queda pendiente de replaquetado por ADMIN_ACTIVOS_TI.
    obligatoria: false,
    soloRoles: ROLES_PLACA,
  },

  {
    id: 'observacionesDevolucion',
    texto: 'Observaciones adicionales (opcional; no influyen en el resultado)',
    tipo: 'TEXTO',
    visibleSi: [],
    obligatoria: false,
  },
];

export const IDS_PREGUNTAS_DEVOLUCION = PREGUNTAS_DEVOLUCION.map((p) => p.id);

function cumple(condicion: Condicion, respuestas: Record<string, unknown>): boolean {
  const valor = respuestas[condicion.campo];
  if (condicion.es !== undefined) return valor === condicion.es;
  if (condicion.noEs !== undefined) return valor !== condicion.noEs;
  if (condicion.incluye !== undefined) return Array.isArray(valor) && valor.includes(condicion.incluye);
  return false;
}

/** ¿Aplica esta pregunta dadas las respuestas (crudas) recibidas? */
export function preguntaAplica(pregunta: Pregunta, respuestas: Record<string, unknown>): boolean {
  if (pregunta.visibleSi.length === 0) return true;
  return pregunta.visibleSi.some((grupo) => grupo.every((c) => cumple(c, respuestas)));
}
