-- CreateEnum
CREATE TYPE "EstadoIdentificacion" AS ENUM ('PENDIENTE', 'CONFIRMADA', 'DESCARTADA');

-- CreateEnum
CREATE TYPE "EvidenciaIdentificacion" AS ENUM ('NO_CONCLUYENTE', 'SERIAL_NO_COINCIDE');

-- CreateTable
CREATE TABLE "identificaciones_pendientes" (
    "id" SERIAL NOT NULL,
    "id_asignacion_origen" INTEGER NOT NULL,
    "id_activo_esperado" INTEGER NOT NULL,
    "id_empleado_entrega" INTEGER NOT NULL,
    "descripcion" TEXT NOT NULL,
    "serial_observado" TEXT,
    "observacion_tecnico" TEXT,
    "evidencia" "EvidenciaIdentificacion" NOT NULL,
    "id_usuario_recibe" INTEGER NOT NULL,
    "fecha_recepcion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_limite" TIMESTAMP(3) NOT NULL,
    "codigo_operacion" TEXT,
    "estado" "EstadoIdentificacion" NOT NULL DEFAULT 'PENDIENTE',
    "observaciones_resolucion" TEXT,
    "id_usuario_resuelve" INTEGER,
    "fecha_resolucion" TIMESTAMP(3),

    CONSTRAINT "identificaciones_pendientes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "identificaciones_pendientes_id_asignacion_origen_key" ON "identificaciones_pendientes"("id_asignacion_origen");

-- CreateIndex
CREATE INDEX "identificaciones_pendientes_estado_fecha_limite_idx" ON "identificaciones_pendientes"("estado", "fecha_limite");

-- AddForeignKey
ALTER TABLE "identificaciones_pendientes" ADD CONSTRAINT "identificaciones_pendientes_id_asignacion_origen_fkey" FOREIGN KEY ("id_asignacion_origen") REFERENCES "asignaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identificaciones_pendientes" ADD CONSTRAINT "identificaciones_pendientes_id_activo_esperado_fkey" FOREIGN KEY ("id_activo_esperado") REFERENCES "activos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identificaciones_pendientes" ADD CONSTRAINT "identificaciones_pendientes_id_empleado_entrega_fkey" FOREIGN KEY ("id_empleado_entrega") REFERENCES "empleados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identificaciones_pendientes" ADD CONSTRAINT "identificaciones_pendientes_id_usuario_recibe_fkey" FOREIGN KEY ("id_usuario_recibe") REFERENCES "usuarios_sistema"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identificaciones_pendientes" ADD CONSTRAINT "identificaciones_pendientes_id_usuario_resuelve_fkey" FOREIGN KEY ("id_usuario_resuelve") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;

