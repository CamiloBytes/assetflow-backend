-- AlterTable
ALTER TABLE "actas_documentos" ADD COLUMN     "archivo_mime_type" TEXT NOT NULL DEFAULT 'application/pdf',
ADD COLUMN     "archivo_tamano_bytes" INTEGER;
