-- AlterTable
ALTER TABLE "lotes_compras" ADD COLUMN     "nombre_lote" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "lotes_compras_nombre_lote_key" ON "lotes_compras"("nombre_lote");
