-- CreateEnum
CREATE TYPE "TipoAsignacion" AS ENUM ('PERMANENTE', 'TEMPORAL');

-- AlterTable
ALTER TABLE "asignaciones" ADD COLUMN     "tipo_asignacion" "TipoAsignacion" NOT NULL DEFAULT 'PERMANENTE';

-- AlterTable
ALTER TABLE "usuarios_sistema" ADD COLUMN     "nombre" TEXT;
