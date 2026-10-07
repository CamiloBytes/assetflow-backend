-- Evidencia estructurada de la inspección de devolución + agrupador de operación.
--
-- Todas las columnas son NULLABLE: las asignaciones ya existentes (y las devoluciones procesadas
-- antes de esta migración) no tienen checklist y no deben inventárselo. El servicio rellena las
-- nuevas solo cuando el cliente envía el checklist anidado.

-- AlterTable
ALTER TABLE "asignaciones" ADD COLUMN     "checklist_devolucion" JSONB,
ADD COLUMN     "codigo_operacion" TEXT,
ADD COLUMN     "defecto_fabricante" BOOLEAN,
ADD COLUMN     "placa_legible" BOOLEAN,
ADD COLUMN     "tipo_afectacion" "TipoAfectacion";

-- CreateIndex
CREATE INDEX "asignaciones_codigo_operacion_idx" ON "asignaciones"("codigo_operacion");

-- Invariante verificable a nivel de base de datos: si se registró un tipo de afectación tiene
-- que existir el checklist que lo respalda (nunca se puede tener evidencia a medias, que es
-- justamente lo que hace consultables estas columnas). Postgres no permite subqueries en CHECK,
-- por eso la condición solo compara columnas de la misma fila.
ALTER TABLE "asignaciones" ADD CONSTRAINT "asignaciones_tipo_afectacion_exige_checklist" CHECK (
    "tipo_afectacion" IS NULL OR "checklist_devolucion" IS NOT NULL
);