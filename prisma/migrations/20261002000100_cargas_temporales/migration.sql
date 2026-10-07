-- AlterTable
ALTER TABLE "asignaciones" ADD COLUMN "id_carga_temporal" INTEGER;

-- CreateTable
CREATE TABLE "cargas_temporales" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "secuencia" INTEGER NOT NULL,
    "id_area" INTEGER NOT NULL,
    "cedula_formador" TEXT NOT NULL,
    "nombre_formador" TEXT NOT NULL,
    "id_usuario" INTEGER NOT NULL,
    "total_registros" INTEGER NOT NULL,
    "total_asignaciones" INTEGER NOT NULL,
    "total_rechazados" INTEGER NOT NULL DEFAULT 0,
    "hash_archivo" TEXT NOT NULL,
    "nombre_archivo" TEXT,
    "ruta_firma_formador" TEXT NOT NULL,
    "id_acta_documento" INTEGER,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cargas_temporales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cargas_temporales_codigo_key" ON "cargas_temporales"("codigo");
CREATE UNIQUE INDEX "cargas_temporales_id_acta_documento_key" ON "cargas_temporales"("id_acta_documento");
CREATE UNIQUE INDEX "cargas_temporales_anio_secuencia_key" ON "cargas_temporales"("anio", "secuencia");
CREATE UNIQUE INDEX "cargas_temporales_hash_archivo_id_area_key" ON "cargas_temporales"("hash_archivo", "id_area");
CREATE INDEX "asignaciones_id_carga_temporal_idx" ON "asignaciones"("id_carga_temporal");

-- AddForeignKey
ALTER TABLE "asignaciones" ADD CONSTRAINT "asignaciones_id_carga_temporal_fkey" FOREIGN KEY ("id_carga_temporal") REFERENCES "cargas_temporales"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cargas_temporales" ADD CONSTRAINT "cargas_temporales_id_area_fkey" FOREIGN KEY ("id_area") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cargas_temporales" ADD CONSTRAINT "cargas_temporales_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cargas_temporales" ADD CONSTRAINT "cargas_temporales_id_acta_documento_fkey" FOREIGN KEY ("id_acta_documento") REFERENCES "actas_documentos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
