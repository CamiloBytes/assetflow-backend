-- Auditoría del replaquetado de una devolución: placa anterior/nueva, quién lo autorizó y cuándo.
-- Todas NULLABLE: las devoluciones existentes no implicaron cambio de placa y no se les inventa nada.

-- AlterTable
ALTER TABLE "asignaciones" ADD COLUMN     "placa_anterior" TEXT,
ADD COLUMN     "placa_nueva" TEXT,
ADD COLUMN     "id_usuario_placa" INTEGER,
ADD COLUMN     "fecha_cambio_placa" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "asignaciones" ADD CONSTRAINT "asignaciones_id_usuario_placa_fkey" FOREIGN KEY ("id_usuario_placa") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;
