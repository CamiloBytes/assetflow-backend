-- CreateEnum
CREATE TYPE "EstadoAsignacion" AS ENUM ('ASIGNADO', 'PENDIENTE_APROBACION', 'DEFINITIVA', 'DEVUELTA');

-- AlterTable
ALTER TABLE "asignaciones" ADD COLUMN     "estado_asignacion" "EstadoAsignacion" NOT NULL DEFAULT 'ASIGNADO',
ADD COLUMN     "fecha_aprobacion" TIMESTAMP(3),
ADD COLUMN     "fecha_deteccion_contratacion" TIMESTAMP(3),
ADD COLUMN     "id_formador" INTEGER,
ADD COLUMN     "id_usuario_aprueba" INTEGER,
ADD COLUMN     "identificacion_persona_temporal" TEXT,
ADD COLUMN     "nombre_persona_temporal" TEXT,
ADD COLUMN     "observaciones_aprobacion" TEXT;

-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "es_temporal" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "asignaciones" ADD CONSTRAINT "asignaciones_id_formador_fkey" FOREIGN KEY ("id_formador") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones" ADD CONSTRAINT "asignaciones_id_usuario_aprueba_fkey" FOREIGN KEY ("id_usuario_aprueba") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;
