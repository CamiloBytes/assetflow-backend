import { BadRequestException } from '@nestjs/common';

interface ClienteSedes {
  sede: { findUnique(args: { where: { id: number } }): Promise<{ id: number; codigo: string; estado: boolean } | null> };
}

/**
 * Todo activo nace atado a una sede del catálogo. La sede se elige de la lista (id), nunca se
 * escribe como texto, así no hay variantes de escritura. Rechaza ids que no existan o sedes
 * desactivadas (no se mete stock nuevo en una sede que ya no opera).
 */
export async function exigirSedeActiva(db: ClienteSedes, idSede: number): Promise<{ id: number; codigo: string }> {
  const sede = await db.sede.findUnique({ where: { id: idSede } });
  if (!sede) throw new BadRequestException(`La sede #${idSede} no existe. Elige una de GET /sedes.`);
  if (!sede.estado) throw new BadRequestException(`La sede ${sede.codigo} está desactivada; no se pueden registrar activos en ella.`);
  return sede;
}

/** Forma con la que los listados y detalles exponen la sede de un activo. */
export function sedeDeActivo(sede: { id: number; codigo: string; nombre: string } | null | undefined) {
  return sede ? { id: sede.id, codigo: sede.codigo, nombre: sede.nombre } : null;
}
