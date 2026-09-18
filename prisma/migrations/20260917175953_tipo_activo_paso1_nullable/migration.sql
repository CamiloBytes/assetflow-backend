-- AlterTable
ALTER TABLE "activos" ADD COLUMN     "id_tipo_activo" INTEGER;

-- CreateTable
CREATE TABLE "tipos_activo" (
    "id" SERIAL NOT NULL,
    "id_categoria_activo" INTEGER NOT NULL,
    "identificador_padre" TEXT NOT NULL,
    "marca" TEXT NOT NULL,
    "modelo" TEXT,
    "descripcion" TEXT,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tipos_activo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tipos_activo_marca_modelo_idx" ON "tipos_activo"("marca", "modelo");

-- CreateIndex
CREATE UNIQUE INDEX "tipos_activo_id_categoria_activo_identificador_padre_key" ON "tipos_activo"("id_categoria_activo", "identificador_padre");

-- CreateIndex
CREATE INDEX "activos_id_tipo_activo_id_estado_idx" ON "activos"("id_tipo_activo", "id_estado");

-- CreateIndex
CREATE INDEX "activos_id_lote_carga_id_tipo_activo_idx" ON "activos"("id_lote_carga", "id_tipo_activo");

-- CreateIndex
CREATE INDEX "activos_id_lote_compra_id_tipo_activo_idx" ON "activos"("id_lote_compra", "id_tipo_activo");

-- AddForeignKey
ALTER TABLE "tipos_activo" ADD CONSTRAINT "tipos_activo_id_categoria_activo_fkey" FOREIGN KEY ("id_categoria_activo") REFERENCES "categorias_activo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activos" ADD CONSTRAINT "activos_id_tipo_activo_fkey" FOREIGN KEY ("id_tipo_activo") REFERENCES "tipos_activo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
