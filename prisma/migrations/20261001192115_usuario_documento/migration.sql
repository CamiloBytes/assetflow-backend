-- AlterTable
ALTER TABLE "usuarios_sistema" ADD COLUMN "documento" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_sistema_documento_key" ON "usuarios_sistema"("documento");
