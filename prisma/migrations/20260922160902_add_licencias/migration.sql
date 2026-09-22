-- CreateEnum
CREATE TYPE "EstadoLicencia" AS ENUM ('ACTIVA', 'VENCIDA', 'SUSPENDIDA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "TipoLicencia" AS ENUM ('USO', 'VOLUMEN', 'SERVICIO', 'OTRO');

-- CreateTable
CREATE TABLE "licencias" (
    "id" SERIAL NOT NULL,
    "producto" TEXT NOT NULL,
    "fabricante" TEXT NOT NULL,
    "tipo_licencia" "TipoLicencia" NOT NULL DEFAULT 'VOLUMEN',
    "cantidad_adquirida" INTEGER NOT NULL,
    "cantidad_utilizada" INTEGER NOT NULL DEFAULT 0,
    "estado" "EstadoLicencia" NOT NULL DEFAULT 'ACTIVA',
    "fecha_adquisicion" TIMESTAMP(3) NOT NULL,
    "fecha_vencimiento" TIMESTAMP(3),
    "costo" DECIMAL(14,2),
    "costo_renovacion" DECIMAL(14,2),
    "id_area_responsable" INTEGER,
    "campana_responsable" TEXT,
    "renovable" BOOLEAN NOT NULL DEFAULT true,
    "observaciones" TEXT,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "licencias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consumo_licencias" (
    "id" SERIAL NOT NULL,
    "id_licencia" INTEGER NOT NULL,
    "id_empleado" INTEGER NOT NULL,
    "fecha_asignacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_liberacion" TIMESTAMP(3),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "observaciones" TEXT,

    CONSTRAINT "consumo_licencias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "renovaciones_licencias" (
    "id" SERIAL NOT NULL,
    "id_licencia" INTEGER NOT NULL,
    "fecha_renovacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "costo_renovacion" DECIMAL(14,2) NOT NULL,
    "fecha_vencimiento_nueva" TIMESTAMP(3) NOT NULL,
    "id_usuario_registrador" INTEGER,
    "observaciones" TEXT,

    CONSTRAINT "renovaciones_licencias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "licencias_estado_fecha_vencimiento_idx" ON "licencias"("estado", "fecha_vencimiento");

-- CreateIndex
CREATE INDEX "licencias_id_area_responsable_idx" ON "licencias"("id_area_responsable");

-- CreateIndex
CREATE INDEX "consumo_licencias_id_licencia_activo_idx" ON "consumo_licencias"("id_licencia", "activo");

-- CreateIndex
CREATE UNIQUE INDEX "consumo_licencias_id_licencia_id_empleado_key" ON "consumo_licencias"("id_licencia", "id_empleado");

-- CreateIndex
CREATE INDEX "renovaciones_licencias_id_licencia_fecha_renovacion_idx" ON "renovaciones_licencias"("id_licencia", "fecha_renovacion");

-- AddForeignKey
ALTER TABLE "licencias" ADD CONSTRAINT "licencias_id_area_responsable_fkey" FOREIGN KEY ("id_area_responsable") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consumo_licencias" ADD CONSTRAINT "consumo_licencias_id_licencia_fkey" FOREIGN KEY ("id_licencia") REFERENCES "licencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consumo_licencias" ADD CONSTRAINT "consumo_licencias_id_empleado_fkey" FOREIGN KEY ("id_empleado") REFERENCES "empleados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "renovaciones_licencias" ADD CONSTRAINT "renovaciones_licencias_id_licencia_fkey" FOREIGN KEY ("id_licencia") REFERENCES "licencias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "renovaciones_licencias" ADD CONSTRAINT "renovaciones_licencias_id_usuario_registrador_fkey" FOREIGN KEY ("id_usuario_registrador") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;
