-- CreateEnum
CREATE TYPE "EstadoActaDocumento" AS ENUM ('PROCESANDO', 'LISTA', 'ERROR');

-- AlterTable
ALTER TABLE "actas_documentos" ADD COLUMN     "estado" "EstadoActaDocumento" NOT NULL DEFAULT 'PROCESANDO',
ADD COLUMN     "mensaje_error" TEXT,
ALTER COLUMN "nombre_archivo" DROP NOT NULL,
ALTER COLUMN "ruta_archivo" DROP NOT NULL;

-- Las actas creadas antes de este cambio ya tienen su archivo generado (flujo síncrono
-- anterior): deben quedar LISTA, no PROCESANDO (que ahora significa "sin archivo todavía").
UPDATE "actas_documentos" SET "estado" = 'LISTA' WHERE "ruta_archivo" IS NOT NULL;
