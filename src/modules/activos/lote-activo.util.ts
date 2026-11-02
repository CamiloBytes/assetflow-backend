/**
 * Lote con el que se anexó un activo (el lote de compra que crea la carga por lote), en forma compacta:
 * sin el valor total del lote ni datos sensibles del proveedor.
 */
export function loteDeActivo(
  lote: {
    id: number;
    nombre: string | null;
    numeroFactura: string | null;
    fechaIngreso: Date;
    proveedor?: { id: number; nombre: string } | null;
  } | null | undefined,
) {
  if (!lote) return null;
  return {
    id: lote.id,
    nombre: lote.nombre,
    numeroFactura: lote.numeroFactura,
    fechaIngreso: lote.fechaIngreso,
    proveedor: lote.proveedor ? { id: lote.proveedor.id, nombre: lote.proveedor.nombre } : null,
  };
}
