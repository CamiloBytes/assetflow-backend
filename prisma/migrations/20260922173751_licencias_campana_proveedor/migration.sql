-- DropIndex
DROP INDEX "consumo_licencias_id_licencia_id_empleado_key";

-- AlterTable
ALTER TABLE "licencias" ADD COLUMN     "id_campana_responsable" INTEGER,
ADD COLUMN     "id_proveedor" INTEGER;

-- CreateTable
CREATE TABLE "campanas" (
    "id" SERIAL NOT NULL,
    "nombre_campana" TEXT NOT NULL,
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campanas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "campanas_nombre_campana_key" ON "campanas"("nombre_campana");

-- CreateIndex
CREATE INDEX "licencias_id_campana_responsable_idx" ON "licencias"("id_campana_responsable");

-- CreateIndex
CREATE INDEX "licencias_id_proveedor_idx" ON "licencias"("id_proveedor");

-- CreateIndex
CREATE INDEX "licencias_producto_idx" ON "licencias"("producto");

-- AddForeignKey
ALTER TABLE "licencias" ADD CONSTRAINT "licencias_id_campana_responsable_fkey" FOREIGN KEY ("id_campana_responsable") REFERENCES "campanas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licencias" ADD CONSTRAINT "licencias_id_proveedor_fkey" FOREIGN KEY ("id_proveedor") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ==========================================================
-- SQL manual (no generado por Prisma)
-- ==========================================================

-- Backfill: convierte los valores de texto libre de campana_responsable en filas del
-- nuevo catalogo campanas y enlaza cada licencia con su campana.
INSERT INTO "campanas" ("nombre_campana", "update_up")
SELECT DISTINCT TRIM("campana_responsable"), CURRENT_TIMESTAMP
FROM "licencias"
WHERE "campana_responsable" IS NOT NULL AND TRIM("campana_responsable") <> ''
ON CONFLICT ("nombre_campana") DO NOTHING;

UPDATE "licencias" l
SET "id_campana_responsable" = c."id"
FROM "campanas" c
WHERE TRIM(l."campana_responsable") = c."nombre_campana"
  AND l."id_campana_responsable" IS NULL;

-- Unicidad parcial: un empleado solo puede tener UN consumo ACTIVO por licencia,
-- pero puede volver a recibirla despues de haberla liberado.
-- Reemplaza al unique total consumo_licencias_id_licencia_id_empleado_key (eliminado arriba),
-- que impedia la reasignacion. Prisma no modela indices parciales, por eso va a mano.
CREATE UNIQUE INDEX "consumo_licencias_activo_unico"
ON "consumo_licencias" ("id_licencia", "id_empleado")
WHERE "activo" = true;

-- Defensa en BD contra sobreconsumo (complementa la validacion transaccional del servicio).
ALTER TABLE "licencias"
ADD CONSTRAINT "licencias_cantidad_valida"
CHECK ("cantidad_utilizada" >= 0 AND "cantidad_utilizada" <= "cantidad_adquirida");
