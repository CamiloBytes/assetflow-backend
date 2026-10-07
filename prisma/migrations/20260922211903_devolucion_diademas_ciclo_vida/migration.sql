-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ClasificacionMovimiento" ADD VALUE 'DIADEMA_DIFERENTE';
ALTER TYPE "ClasificacionMovimiento" ADD VALUE 'SIN_PLACA_CONFIRMADA';
ALTER TYPE "ClasificacionMovimiento" ADD VALUE 'SIN_PLACA_NO_IDENTIFICADA';

-- AlterEnum
ALTER TYPE "EstadoActivo" ADD VALUE 'EN_REVISION';

-- AlterEnum
ALTER TYPE "EstadoSolicitud" ADD VALUE 'APROBADA_NIVEL_1';

-- AlterEnum
ALTER TYPE "RolNombre" ADD VALUE 'TECNICO_II';

-- AlterEnum
ALTER TYPE "TipoSolicitud" ADD VALUE 'REVISION';

-- AlterTable
ALTER TABLE "asignaciones" ADD COLUMN     "diadema_funcional" BOOLEAN,
ADD COLUMN     "diadema_identificada" BOOLEAN,
ADD COLUMN     "id_activo_recibido" INTEGER,
ADD COLUMN     "placa_coincide" BOOLEAN;

-- AlterTable
ALTER TABLE "solicitudes" ADD COLUMN     "fecha_aprobacion_nivel1" TIMESTAMP(3),
ADD COLUMN     "id_asignacion_origen" INTEGER,
ADD COLUMN     "id_usuario_aprueba_nivel1" INTEGER,
ADD COLUMN     "observaciones_nivel1" TEXT;

-- CreateTable
CREATE TABLE "replaqueteos_activo" (
    "id" SERIAL NOT NULL,
    "id_activo_anterior" INTEGER NOT NULL,
    "id_activo_nuevo" INTEGER NOT NULL,
    "motivo" TEXT,
    "id_usuario" INTEGER,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "replaqueteos_activo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "replaqueteos_activo_id_activo_nuevo_key" ON "replaqueteos_activo"("id_activo_nuevo");

-- CreateIndex
CREATE INDEX "solicitudes_id_asignacion_origen_idx" ON "solicitudes"("id_asignacion_origen");

-- AddForeignKey
ALTER TABLE "asignaciones" ADD CONSTRAINT "asignaciones_id_activo_recibido_fkey" FOREIGN KEY ("id_activo_recibido") REFERENCES "activos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes" ADD CONSTRAINT "solicitudes_id_asignacion_origen_fkey" FOREIGN KEY ("id_asignacion_origen") REFERENCES "asignaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes" ADD CONSTRAINT "solicitudes_id_usuario_aprueba_nivel1_fkey" FOREIGN KEY ("id_usuario_aprueba_nivel1") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "replaqueteos_activo" ADD CONSTRAINT "replaqueteos_activo_id_activo_anterior_fkey" FOREIGN KEY ("id_activo_anterior") REFERENCES "activos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "replaqueteos_activo" ADD CONSTRAINT "replaqueteos_activo_id_activo_nuevo_fkey" FOREIGN KEY ("id_activo_nuevo") REFERENCES "activos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "replaqueteos_activo" ADD CONSTRAINT "replaqueteos_activo_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;
