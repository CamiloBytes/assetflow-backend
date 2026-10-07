-- Las actas (log legado y documentos PDF) se conectan al movimiento del dominio y a la
-- operación agrupadora.

-- AlterTable
ALTER TABLE "actas" ADD COLUMN "codigo_operacion" TEXT;

-- AlterTable
ALTER TABLE "actas_documentos" ADD COLUMN     "codigo_operacion" TEXT,
ADD COLUMN     "tipo_movimiento" "TipoMovimiento";

-- CreateIndex
CREATE INDEX "actas_documentos_codigo_operacion_idx" ON "actas_documentos"("codigo_operacion");

-- Backfill: ActaDocumento.tipoOperacion y TipoMovimiento comparten valores para ASIGNACION y
-- DEVOLUCION, así que la correspondencia es 1:1 y no hay ambigüedad. CARGA_TEMPORAL no tiene
-- equivalente en TipoMovimiento (es un agrupador de la carga, no un movimiento) y queda NULL a
-- propósito.
-- CASE explícito y no un cast: Postgres no permite convertir un enum a otro
-- ("no se puede convertir el tipo TipoOperacionActa a TipoMovimiento"), aunque los valores
-- coincidan. El CASE además documenta el mapeo valor por valor, que es justo lo que hace
-- inseguro un cast directo: si mañana se agrega un valor a uno de los dos enums, el cast
-- sigue compilando y el backfill mentiría.
UPDATE "actas_documentos"
SET "tipo_movimiento" = CASE "tipo_operacion"
        WHEN 'ASIGNACION' THEN 'ASIGNACION'::"TipoMovimiento"
        WHEN 'DEVOLUCION' THEN 'DEVOLUCION'::"TipoMovimiento"
        ELSE NULL
    END
WHERE "tipo_operacion" IN ('ASIGNACION', 'DEVOLUCION', 'CAMBIO');

-- Se propaga el código de operación desde el log legacy hacia el PDF ya generado, uniendo ambas
-- tablas por la única clave que comparten (idAsignacion == idRegistro).
UPDATE "actas_documentos" d
SET "codigo_operacion" = a."codigo_operacion"
FROM "actas" a
WHERE d."id_registro" = a."id_asignacion"
  AND a."codigo_operacion" IS NOT NULL
  AND d."codigo_operacion" IS NULL;