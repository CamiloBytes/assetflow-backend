-- CreateEnum
CREATE TYPE "EstadoCasoUnidadAjena" AS ENUM ('ABIERTO', 'RESUELTO');

-- CreateEnum
CREATE TYPE "ResolucionCasoUnidadAjena" AS ENUM ('DEVOLUCION_INCORRECTA_CONFIRMADA', 'INTERCAMBIO_ENTRE_EMPLEADOS', 'PRESTAMO_AUTORIZADO', 'ERROR_DE_CAPTURA', 'DATO_INCONSISTENTE');

-- CreateTable
CREATE TABLE "casos_unidad_ajena" (
    "id" SERIAL NOT NULL,
    "id_asignacion_origen" INTEGER NOT NULL,
    "id_activo_asignado" INTEGER NOT NULL,
    "id_activo_recibido" INTEGER NOT NULL,
    "id_empleado_entrega" INTEGER NOT NULL,
    "id_empleado_titular" INTEGER,
    "id_asignacion_titular" INTEGER,
    "estado_activo_recibido" TEXT NOT NULL,
    "observacion_tecnico" TEXT NOT NULL,
    "id_usuario_recibe" INTEGER NOT NULL,
    "fecha_recepcion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "codigo_operacion" TEXT,
    "id_caso_relacionado" INTEGER,
    "estado" "EstadoCasoUnidadAjena" NOT NULL DEFAULT 'ABIERTO',
    "resolucion" "ResolucionCasoUnidadAjena",
    "observaciones_resolucion" TEXT,
    "id_usuario_resuelve" INTEGER,
    "fecha_resolucion" TIMESTAMP(3),

    CONSTRAINT "casos_unidad_ajena_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "casos_unidad_ajena_id_asignacion_origen_key" ON "casos_unidad_ajena"("id_asignacion_origen");

-- CreateIndex
CREATE UNIQUE INDEX "casos_unidad_ajena_id_caso_relacionado_key" ON "casos_unidad_ajena"("id_caso_relacionado");

-- CreateIndex
CREATE INDEX "casos_unidad_ajena_estado_idx" ON "casos_unidad_ajena"("estado");

-- CreateIndex
CREATE INDEX "casos_unidad_ajena_id_activo_asignado_idx" ON "casos_unidad_ajena"("id_activo_asignado");

-- CreateIndex
CREATE INDEX "casos_unidad_ajena_id_activo_recibido_idx" ON "casos_unidad_ajena"("id_activo_recibido");

-- AddForeignKey
ALTER TABLE "casos_unidad_ajena" ADD CONSTRAINT "casos_unidad_ajena_id_asignacion_origen_fkey" FOREIGN KEY ("id_asignacion_origen") REFERENCES "asignaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "casos_unidad_ajena" ADD CONSTRAINT "casos_unidad_ajena_id_activo_asignado_fkey" FOREIGN KEY ("id_activo_asignado") REFERENCES "activos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "casos_unidad_ajena" ADD CONSTRAINT "casos_unidad_ajena_id_activo_recibido_fkey" FOREIGN KEY ("id_activo_recibido") REFERENCES "activos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "casos_unidad_ajena" ADD CONSTRAINT "casos_unidad_ajena_id_empleado_entrega_fkey" FOREIGN KEY ("id_empleado_entrega") REFERENCES "empleados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "casos_unidad_ajena" ADD CONSTRAINT "casos_unidad_ajena_id_empleado_titular_fkey" FOREIGN KEY ("id_empleado_titular") REFERENCES "empleados"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "casos_unidad_ajena" ADD CONSTRAINT "casos_unidad_ajena_id_usuario_recibe_fkey" FOREIGN KEY ("id_usuario_recibe") REFERENCES "usuarios_sistema"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "casos_unidad_ajena" ADD CONSTRAINT "casos_unidad_ajena_id_caso_relacionado_fkey" FOREIGN KEY ("id_caso_relacionado") REFERENCES "casos_unidad_ajena"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "casos_unidad_ajena" ADD CONSTRAINT "casos_unidad_ajena_id_usuario_resuelve_fkey" FOREIGN KEY ("id_usuario_resuelve") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;

