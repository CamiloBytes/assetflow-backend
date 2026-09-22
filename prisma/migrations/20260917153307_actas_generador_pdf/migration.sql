-- CreateEnum
CREATE TYPE "TipoActivoActa" AS ENUM ('DIADEMA', 'PC', 'PANTALLA', 'OTRO');

-- CreateEnum
CREATE TYPE "TipoOperacionActa" AS ENUM ('ASIGNACION', 'DEVOLUCION');

-- CreateTable
CREATE TABLE "actas_documentos" (
    "id" SERIAL NOT NULL,
    "tipo_activo" "TipoActivoActa" NOT NULL,
    "tipo_operacion" "TipoOperacionActa" NOT NULL,
    "sede" TEXT NOT NULL,
    "id_registro" INTEGER NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL,
    "consecutivo" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "nombre_archivo" TEXT NOT NULL,
    "ruta_archivo" TEXT NOT NULL,
    "generado_por_usuario" INTEGER,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "actas_documentos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "actas_documentos_tipo_activo_tipo_operacion_consecutivo_ver_key" ON "actas_documentos"("tipo_activo", "tipo_operacion", "consecutivo", "version");

-- AddForeignKey
ALTER TABLE "actas_documentos" ADD CONSTRAINT "actas_documentos_generado_por_usuario_fkey" FOREIGN KEY ("generado_por_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;
