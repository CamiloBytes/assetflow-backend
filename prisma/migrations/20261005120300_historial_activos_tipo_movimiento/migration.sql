-- El historial deja de ser solo texto: cada entrada guarda el tipo de movimiento del dominio.
--
-- Backfill: las entradas históricas no tienen tipo de movimiento propio, pero su `accion` ya
-- distingue de forma fiable entre las tres familias (ver traducirAccion() en
-- historial-activo-presentacion.util.ts). Se rellena SOLO lo que se puede afirmar con certeza a
-- partir del prefijo; el resto queda NULL y el servicio lo trata como "no clasificado".

-- AlterTable
ALTER TABLE "historial_activos" ADD COLUMN     "tipo_movimiento" "TipoMovimiento",
ADD COLUMN     "codigo_operacion" TEXT;

-- CreateIndex
CREATE INDEX "historial_activos_tipo_movimiento_idx" ON "historial_activos"("tipo_movimiento");

-- CreateIndex
CREATE INDEX "historial_activos_codigo_operacion_idx" ON "historial_activos"("codigo_operacion");

-- CreateIndex
CREATE INDEX "historial_activos_id_activo_fecha_accion_idx" ON "historial_activos"("id_activo", "fecha_accion");

-- Backfill por prefijo de accion (ASIGNACION* / DEVOLUCION*). Se excluyen a propósito las
-- acciones que NO son un movimiento de activo (SOLICITUD_*, CAMBIO_ESTADO_*, REPLAQUETEO*,
-- DETECCION_CONTRATACION, INGRESO): son eventos de otro tipo y prefijarlos como ASIGNACION/
-- DEVOLUCION mentiría en un filtro por tipo de movimiento.
UPDATE "historial_activos"
SET "tipo_movimiento" = 'ASIGNACION'
WHERE "accion" LIKE 'ASIGNACION%';

UPDATE "historial_activos"
SET "tipo_movimiento" = 'DEVOLUCION'
WHERE "accion" LIKE 'DEVOLUCION%';