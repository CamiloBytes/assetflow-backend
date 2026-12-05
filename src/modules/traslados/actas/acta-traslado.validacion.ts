import { isISO8601 } from 'class-validator';
import { FORMATO_FECHA_ACTA, PropiedadElementos } from '../dto/traslados.dto';
import type { ActaTrasladoSnapshot, ElementoActa, SedeActa } from './acta-traslado.types';

const objeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);

const texto = (valor: unknown): valor is string =>
  typeof valor === 'string' && valor.trim().length > 0;

const opcional = (valor: unknown): valor is string | null | undefined =>
  valor == null || typeof valor === 'string';

function sede(valor: unknown): valor is SedeActa {
  return objeto(valor) && typeof valor.id === 'number' && Number.isSafeInteger(valor.id) &&
    texto(valor.codigo) && texto(valor.nombre) && opcional(valor.ciudad);
}

function elemento(valor: unknown): valor is ElementoActa {
  return objeto(valor) && typeof valor.placa === 'string' && opcional(valor.categoria) && opcional(valor.descripcion) &&
    opcional(valor.modelo) && opcional(valor.marca) && opcional(valor.serial);
}

function propiedad(valor: Record<string, unknown>): boolean {
  return valor.propiedadElementos === PropiedadElementos.ATLANTIC ||
    (valor.propiedadElementos === PropiedadElementos.TERCERO && texto(valor.nombreTercero));
}

export function esFechaActa(valor: unknown): valor is string {
  return typeof valor === 'string' && FORMATO_FECHA_ACTA.test(valor) && isISO8601(valor, { strict: true });
}

export function leerActaTraslado(valor: unknown, etapa: ActaTrasladoSnapshot['etapa']): ActaTrasladoSnapshot | null {
  if (!objeto(valor) || valor.version !== 1 || valor.etapa !== etapa ||
      !sede(valor.sedeOrigen) || !sede(valor.sedeDestino) || !opcional(valor.ciudad) ||
      !(valor.fecha === null || (typeof valor.fecha === 'string' && isISO8601(valor.fecha, { strict: true }) &&
        Number.isFinite(Date.parse(valor.fecha)))) ||
      (valor.fechaActa !== undefined && !esFechaActa(valor.fechaActa)) ||
      !texto(valor.nombreVigilante) || !propiedad(valor) || !opcional(valor.nombreTercero) ||
      !opcional(valor.observaciones) || !opcional(valor.vigilanteEntradaPrevisto) ||
      !Array.isArray(valor.elementos) || !valor.elementos.length || !valor.elementos.every(elemento)) {
    return null;
  }
  return valor as unknown as ActaTrasladoSnapshot;
}

export interface DatosSalidaGuardados {
  nombreVigilante: string;
  nombreVigilanteEntrada: string | null;
  propiedadElementos: PropiedadElementos;
  nombreTercero: string | null;
  observaciones: string | null;
}

export function leerDatosSalida(valor: unknown): DatosSalidaGuardados | null {
  if (!objeto(valor) || !texto(valor.nombreVigilante) || !propiedad(valor) ||
      !opcional(valor.nombreVigilanteEntrada) || !opcional(valor.observaciones)) return null;
  return {
    nombreVigilante: valor.nombreVigilante.trim(),
    nombreVigilanteEntrada: valor.nombreVigilanteEntrada?.trim() || null,
    propiedadElementos: valor.propiedadElementos as PropiedadElementos,
    nombreTercero: valor.propiedadElementos === PropiedadElementos.TERCERO ? (valor.nombreTercero as string).trim() : null,
    observaciones: valor.observaciones?.trim() || null,
  };
}
