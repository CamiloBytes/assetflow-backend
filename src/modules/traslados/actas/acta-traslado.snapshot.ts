import type { ActaTrasladoSnapshot, ElementoActa, SedeActa } from './acta-traslado.types';
import { PropiedadElementos } from '../dto/traslados.dto';

export interface SedeFuente { id: number; codigo: string; nombre: string; ciudad: string | null }
export interface ItemFuente {
  numeroActivo: string;
  serial: string | null;
  activo: { serial: string | null; categoria: { nombreCategoria: string } | null; tipoActivo: { descripcion: string | null; marca: string | null; modelo: string | null } | null };
}

const limpio = (v: string | null | undefined): string | null => (v && v.trim() ? v.trim() : null);
const sedeActa = (s: SedeFuente): SedeActa => ({ id: s.id, codigo: s.codigo, nombre: s.nombre, ciudad: limpio(s.ciudad) });

/** Una fila por activo (cantidad 1). Lo ausente queda en null y el PDF lo imprime como NA. */
export function elementosDeItems(items: ItemFuente[]): ElementoActa[] {
  return items.map(i => ({
    categoria: limpio(i.activo.categoria?.nombreCategoria),
    // Sin descripción propia del tipo se usa el nombre de la categoría (DIADEMA, YUBIKEY…), no un dato inventado.
    descripcion: limpio(i.activo.tipoActivo?.descripcion) ?? limpio(i.activo.categoria?.nombreCategoria),
    modelo: limpio(i.activo.tipoActivo?.modelo),
    marca: limpio(i.activo.tipoActivo?.marca),
    // El serial del item es la instantánea tomada al solicitar el traslado.
    serial: limpio(i.serial) ?? limpio(i.activo.serial),
    placa: i.numeroActivo,
  }));
}

interface Comun { sedeOrigen: SedeFuente; sedeDestino: SedeFuente; fecha: Date; nombreVigilante: string; observaciones?: string | null }

export function snapshotSalida(d: Comun & { nombreVigilanteEntrada?: string | null; items: ItemFuente[]; propiedadElementos: PropiedadElementos; nombreTercero?: string | null }): ActaTrasladoSnapshot {
  const tercero = d.propiedadElementos === PropiedadElementos.TERCERO;
  return {
    version: 1, etapa: 'SALIDA',
    sedeOrigen: sedeActa(d.sedeOrigen), sedeDestino: sedeActa(d.sedeDestino),
    ciudad: limpio(d.sedeOrigen.ciudad),
    fecha: d.fecha.toISOString(),
    nombreVigilante: d.nombreVigilante.trim(),
    propiedadElementos: d.propiedadElementos,
    nombreTercero: tercero ? limpio(d.nombreTercero) : null,
    observaciones: limpio(d.observaciones),
    elementos: elementosDeItems(d.items),
    vigilanteEntradaPrevisto: limpio(d.nombreVigilanteEntrada),
  };
}

/** La entrada reutiliza los elementos y la propiedad congelados en la salida: nada se recalcula del catálogo. */
/**
 * Entrada para imprimir en la sede origen al autorizar la salida, sin esperar la recepción: misma estructura,
 * con el vigilante destino previsto y la misma fecha de la salida (sale el mismo día); la hora no se imprime. No se guarda.
 */
export function entradaProvisional(salida: ActaTrasladoSnapshot): ActaTrasladoSnapshot {
  return { ...salida, etapa: 'ENTRADA', ciudad: salida.sedeDestino.ciudad, fecha: salida.fecha, nombreVigilante: salida.vigilanteEntradaPrevisto?.trim() ?? '', vigilanteEntradaPrevisto: undefined };
}

export function snapshotEntrada(d: Comun & { salida: ActaTrasladoSnapshot | null }): ActaTrasladoSnapshot {
  return {
    version: 1, etapa: 'ENTRADA',
    sedeOrigen: sedeActa(d.sedeOrigen), sedeDestino: sedeActa(d.sedeDestino),
    ciudad: limpio(d.sedeDestino.ciudad),
    // Sale el mismo día: la entrada lleva la fecha de la salida.
    fecha: d.salida?.fecha ?? d.fecha.toISOString(),
    nombreVigilante: d.nombreVigilante.trim(),
    propiedadElementos: d.salida?.propiedadElementos ?? null,
    nombreTercero: d.salida?.nombreTercero ?? null,
    observaciones: limpio(d.observaciones),
    elementos: d.salida?.elementos ?? null,
  };
}
