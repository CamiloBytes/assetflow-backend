import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TipoAfectacion } from '@prisma/client';
import { RolNombre } from '../../../common/enums/rol.enum';
import { DevolucionDto } from '../dto/devolucion.dto';
import { FallaFuncional, MetodoConfirmacionIdentidad, ROLES_PLACA } from './devolucion.enums';
import { PREGUNTAS_DEVOLUCION, preguntaAplica } from './preguntas-devolucion';

/**
 * Respuestas del cuestionario ya validadas y completas. Toda la lógica de negocio de la devolución
 * lee ESTA forma, nunca el DTO crudo.
 *
 * Es la evidencia que se persiste (JSON `checklistDevolucion`): lo que se guarda son las RESPUESTAS,
 * no solo el resultado, para poder auditar "¿por qué esta diadema fue dada de baja?".
 */
export interface RespuestasDevolucion {
  funcional: boolean;
  danioFisico: boolean;
  tiposDanio: TipoAfectacion[];
  observacionDanio: string | null;
  /** null cuando no aplica (no hubo daño físico en una unidad funcional, o la unidad no es funcional). */
  afectaFuncionamiento: boolean | null;
  /** Falla(s) de una unidad que no sirve. Un daño que afecta el funcionamiento aporta DANO_FISICO. */
  fallasPrincipales: FallaFuncional[];
  descripcionFalla: string | null;
  /** Declarado por el técnico; el backend lo cruza con la ventana de garantía del lote. */
  defectoFabricante: boolean | null;

  placaVisible: boolean;
  numeroPlaca: string | null;
  identidadConfirmada: boolean | null;
  metodoConfirmacion: MetodoConfirmacionIdentidad | null;
  observacionMetodo: string | null;
  /** Serial leído en la unidad recibida (el que confirma por serial, o el que se alcanzó a ver). */
  serialRecibido?: string | null;
  /** Solo cuando llegó sin placa y sin confirmar: cómo es la unidad. */
  descripcionUnidadRecibida?: string | null;
  /** Solo la puede traer ADMIN_ACTIVOS_TI. */
  nuevaPlaca: string | null;

  /** Complemento libre del técnico. Nunca interviene en el resultado. */
  observacionesDevolucion: string | null;

  /**
   * Derivado: la unidad sirve de verdad. Es `funcional` salvo que el daño físico declarado afecte
   * el funcionamiento; las reglas de resultado usan este valor, no la respuesta suelta.
   */
  funcionalEfectivo: boolean;
}

function haySiValor(valor: unknown): boolean {
  if (valor === undefined || valor === null) return false;
  if (typeof valor === 'string') return valor.trim().length > 0;
  if (Array.isArray(valor)) return valor.length > 0;
  return true;
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim().length ? valor.trim() : null;
}

/**
 * Valida el cuestionario contra el árbol de preguntas y lo normaliza.
 *
 *  - 403 si alguien sin permiso intenta registrar una placa (antes de mirar nada más: no se le
 *    revela qué le falta a quien no puede hacer la operación).
 *  - 400 si falta una pregunta obligatoria que aplica, o si se respondió una que NO aplica
 *    (información inconsistente: p. ej. tipo de daño en una unidad sin daño).
 */
export function normalizarRespuestasDevolucion(dto: DevolucionDto, rolUsuario: RolNombre): RespuestasDevolucion {
  if (!dto || typeof dto !== 'object') {
    throw new BadRequestException('Falta la inspección de la devolución (respuestas del cuestionario).');
  }
  const crudo = dto as unknown as Record<string, unknown>;

  if (haySiValor(crudo.nuevaPlaca) && !ROLES_PLACA.includes(rolUsuario)) {
    throw new ForbiddenException(
      'Solo ADMIN_ACTIVOS_TI puede registrar o modificar una placa. Si la unidad no tiene placa, la devolución queda pendiente de replaquetado.',
    );
  }

  const faltantes: string[] = [];
  const noAplican: string[] = [];
  for (const pregunta of PREGUNTAS_DEVOLUCION) {
    const aplica = preguntaAplica(pregunta, crudo);
    const respondida = haySiValor(crudo[pregunta.id]);
    if (aplica && pregunta.obligatoria && !respondida) faltantes.push(pregunta.id);
    if (!aplica && respondida) noAplican.push(pregunta.id);
  }
  if (faltantes.length || noAplican.length) {
    const mensajes: string[] = [];
    if (faltantes.length) mensajes.push(`Faltan respuestas obligatorias de la inspección: ${faltantes.join(', ')}.`);
    if (noAplican.length) {
      mensajes.push(
        `Estas respuestas no aplican según las respuestas anteriores (información inconsistente): ${noAplican.join(', ')}.`,
      );
    }
    throw new BadRequestException({ message: mensajes, faltantes, noAplican, error: 'Bad Request', statusCode: 400 });
  }

  const funcional = dto.funcional;
  const afecta = funcional && dto.danioFisico === true ? (dto.afectaFuncionamiento ?? null) : null;
  const funcionalEfectivo = funcional && afecta !== true;

  const fallas = funcional ? (afecta === true ? [FallaFuncional.DANO_FISICO] : []) : (dto.fallasPrincipales ?? []);
  const danioFisico = funcional ? dto.danioFisico === true : fallas.includes(FallaFuncional.DANO_FISICO);

  return {
    funcional,
    danioFisico,
    tiposDanio: danioFisico ? (dto.tiposDanio ?? []) : [],
    observacionDanio: danioFisico ? texto(dto.observacionDanio) : null,
    afectaFuncionamiento: afecta,
    fallasPrincipales: fallas,
    descripcionFalla: texto(dto.descripcionFalla),
    defectoFabricante: funcionalEfectivo ? null : (dto.defectoFabricante ?? null),
    placaVisible: dto.placaVisible,
    numeroPlaca: dto.placaVisible ? texto(dto.numeroPlaca) : null,
    identidadConfirmada: dto.placaVisible ? null : (dto.identidadConfirmada ?? null),
    metodoConfirmacion: dto.placaVisible ? null : (dto.metodoConfirmacion ?? null),
    observacionMetodo: texto(dto.observacionMetodo),
    serialRecibido: texto(dto.serialRecibido) ?? texto(dto.serialObservado),
    descripcionUnidadRecibida: texto(dto.descripcionUnidadRecibida),
    nuevaPlaca: texto(dto.nuevaPlaca),
    observacionesDevolucion: texto(dto.observacionesDevolucion),
    funcionalEfectivo,
  };
}

/** Quita lo que no se guarda dentro del JSON de respuestas (la placa nueva vive en columnas de auditoría). */
export function paraPersistir(r: RespuestasDevolucion): Omit<RespuestasDevolucion, 'nuevaPlaca'> {
  const { nuevaPlaca: _nuevaPlaca, ...resto } = r;
  return resto;
}
