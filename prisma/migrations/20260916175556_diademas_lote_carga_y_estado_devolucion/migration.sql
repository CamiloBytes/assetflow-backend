-- CreateEnum
CREATE TYPE "EstadoDevolucion" AS ENUM ('SIN_NOVEDAD', 'CON_NOVEDAD');

-- AlterTable
ALTER TABLE "activos" ADD COLUMN     "id_lote_carga" INTEGER;

-- AlterTable
ALTER TABLE "asignaciones" ADD COLUMN     "estado_devolucion" "EstadoDevolucion";

-- CreateTable
CREATE TABLE "lotes_carga" (
    "id" SERIAL NOT NULL,
    "numero" INTEGER NOT NULL,
    "sede" TEXT NOT NULL,
    "fecha_carga" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivo_origen" TEXT,

    CONSTRAINT "lotes_carga_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lotes_carga_numero_sede_key" ON "lotes_carga"("numero", "sede");

-- AddForeignKey
ALTER TABLE "activos" ADD CONSTRAINT "activos_id_lote_carga_fkey" FOREIGN KEY ("id_lote_carga") REFERENCES "lotes_carga"("id") ON DELETE SET NULL ON UPDATE CASCADE;
