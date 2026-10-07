-- Firma del perfil del usuario (ruta relativa a ACTAS_STORAGE_PATH).

-- AlterTable
ALTER TABLE "usuarios_sistema" ADD COLUMN "ruta_firma" TEXT;
