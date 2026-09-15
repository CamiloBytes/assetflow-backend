-- CreateEnum
CREATE TYPE "EstadoLaboral" AS ENUM ('ACTIVO', 'INACTIVO');

-- CreateEnum
CREATE TYPE "EstadoActivo" AS ENUM ('DISPONIBLE', 'ASIGNADO', 'EN_GARANTIA', 'DADO_DE_BAJA');

-- CreateEnum
CREATE TYPE "TipoSolicitud" AS ENUM ('BAJA', 'DESCUENTO');

-- CreateEnum
CREATE TYPE "EstadoSolicitud" AS ENUM ('PENDIENTE', 'APROBADA', 'RECHAZADA');

-- CreateEnum
CREATE TYPE "TipoMovimiento" AS ENUM ('ASIGNACION', 'DEVOLUCION');

-- CreateEnum
CREATE TYPE "RolNombre" AS ENUM ('ADMIN_SISTEMA', 'ADMIN_ACTIVOS_TI', 'TECNICO');

-- CreateTable
CREATE TABLE "roles" (
    "id" SERIAL NOT NULL,
    "nombre" "RolNombre" NOT NULL,
    "descripcion" TEXT,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios_sistema" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "id_rol" INTEGER NOT NULL,
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "refresh_token_hash" TEXT,
    "intentos_fallidos" INTEGER NOT NULL DEFAULT 0,
    "bloqueado_hasta" TIMESTAMP(3),
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usuarios_sistema_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "areas" (
    "id" SERIAL NOT NULL,
    "nombre_area" TEXT NOT NULL,

    CONSTRAINT "areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "empleados" (
    "id" SERIAL NOT NULL,
    "identificacion" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "id_area" INTEGER,
    "cargo" TEXT,
    "estado_laboral" "EstadoLaboral" NOT NULL DEFAULT 'ACTIVO',
    "fecha_desactivacion" TIMESTAMP(3),
    "ultima_sincronizacion" TIMESTAMP(3),

    CONSTRAINT "empleados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proveedores" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "nit" TEXT NOT NULL,
    "contacto" TEXT,
    "telefono" TEXT,
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proveedores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lotes_compras" (
    "id" SERIAL NOT NULL,
    "id_provedor" INTEGER NOT NULL,
    "orden_de_compra" TEXT,
    "numero_factura" TEXT,
    "fecha_ingreso" TIMESTAMP(3) NOT NULL,
    "fecha_inicio_garantia" TIMESTAMP(3),
    "fecha_final_garantia" TIMESTAMP(3),
    "valor_total" DECIMAL(14,2),

    CONSTRAINT "lotes_compras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categorias_activo" (
    "id" SERIAL NOT NULL,
    "nombre_categoria" TEXT NOT NULL,
    "descripcion" TEXT,

    CONSTRAINT "categorias_activo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estados" (
    "id" SERIAL NOT NULL,
    "nombre_estado" "EstadoActivo" NOT NULL,

    CONSTRAINT "estados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activos" (
    "id" SERIAL NOT NULL,
    "numero_activo" TEXT NOT NULL,
    "id_categoria_activo" INTEGER NOT NULL,
    "id_lote_compra" INTEGER,
    "marca" TEXT NOT NULL,
    "modelo" TEXT,
    "serial" TEXT,
    "fecha_ingreso" TIMESTAMP(3) NOT NULL,
    "valor_activo" DECIMAL(14,2),
    "valor_descuento" DECIMAL(14,2),
    "id_estado" INTEGER NOT NULL,
    "especificaciones_tecnicas" JSONB,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asignaciones" (
    "id" SERIAL NOT NULL,
    "id_activo" INTEGER NOT NULL,
    "id_empleado" INTEGER NOT NULL,
    "fecha_asignacion" TIMESTAMP(3) NOT NULL,
    "fecha_devolucion" TIMESTAMP(3),
    "observaciones_entrega" TEXT,
    "observaciones_devolucion" TEXT,
    "origen_historico" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "asignaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "actas" (
    "id" SERIAL NOT NULL,
    "id_asignacion" INTEGER NOT NULL,
    "tipo_movimiento" "TipoMovimiento" NOT NULL,
    "fecha_generacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generado_por_usuario" INTEGER NOT NULL,
    "contenido_acta" TEXT,
    "observaciones" TEXT,

    CONSTRAINT "actas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "solicitudes" (
    "id" SERIAL NOT NULL,
    "id_activo" INTEGER NOT NULL,
    "id_usuario_solicita" INTEGER NOT NULL,
    "id_usuario_aprueba" INTEGER,
    "tipo_solicitud" "TipoSolicitud" NOT NULL,
    "motivo" TEXT NOT NULL,
    "estado_solicitud" "EstadoSolicitud" NOT NULL DEFAULT 'PENDIENTE',
    "fecha_solicitud" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_respuesta" TIMESTAMP(3),
    "observaciones_respuesta" TEXT,

    CONSTRAINT "solicitudes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historial_activos" (
    "id" SERIAL NOT NULL,
    "id_activo" INTEGER NOT NULL,
    "id_usuario" INTEGER,
    "accion" TEXT NOT NULL,
    "detalles" JSONB,
    "fecha_accion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historial_activos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_nombre_key" ON "roles"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_sistema_email_key" ON "usuarios_sistema"("email");

-- CreateIndex
CREATE UNIQUE INDEX "empleados_identificacion_key" ON "empleados"("identificacion");

-- CreateIndex
CREATE UNIQUE INDEX "proveedores_nit_key" ON "proveedores"("nit");

-- CreateIndex
CREATE UNIQUE INDEX "categorias_activo_nombre_categoria_key" ON "categorias_activo"("nombre_categoria");

-- CreateIndex
CREATE UNIQUE INDEX "estados_nombre_estado_key" ON "estados"("nombre_estado");

-- CreateIndex
CREATE UNIQUE INDEX "activos_numero_activo_key" ON "activos"("numero_activo");

-- CreateIndex
CREATE UNIQUE INDEX "activos_serial_key" ON "activos"("serial");

-- AddForeignKey
ALTER TABLE "usuarios_sistema" ADD CONSTRAINT "usuarios_sistema_id_rol_fkey" FOREIGN KEY ("id_rol") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_id_area_fkey" FOREIGN KEY ("id_area") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lotes_compras" ADD CONSTRAINT "lotes_compras_id_provedor_fkey" FOREIGN KEY ("id_provedor") REFERENCES "proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activos" ADD CONSTRAINT "activos_id_categoria_activo_fkey" FOREIGN KEY ("id_categoria_activo") REFERENCES "categorias_activo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activos" ADD CONSTRAINT "activos_id_lote_compra_fkey" FOREIGN KEY ("id_lote_compra") REFERENCES "lotes_compras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activos" ADD CONSTRAINT "activos_id_estado_fkey" FOREIGN KEY ("id_estado") REFERENCES "estados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones" ADD CONSTRAINT "asignaciones_id_activo_fkey" FOREIGN KEY ("id_activo") REFERENCES "activos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones" ADD CONSTRAINT "asignaciones_id_empleado_fkey" FOREIGN KEY ("id_empleado") REFERENCES "empleados"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas" ADD CONSTRAINT "actas_id_asignacion_fkey" FOREIGN KEY ("id_asignacion") REFERENCES "asignaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas" ADD CONSTRAINT "actas_generado_por_usuario_fkey" FOREIGN KEY ("generado_por_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes" ADD CONSTRAINT "solicitudes_id_activo_fkey" FOREIGN KEY ("id_activo") REFERENCES "activos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes" ADD CONSTRAINT "solicitudes_id_usuario_solicita_fkey" FOREIGN KEY ("id_usuario_solicita") REFERENCES "usuarios_sistema"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes" ADD CONSTRAINT "solicitudes_id_usuario_aprueba_fkey" FOREIGN KEY ("id_usuario_aprueba") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_activos" ADD CONSTRAINT "historial_activos_id_activo_fkey" FOREIGN KEY ("id_activo") REFERENCES "activos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_activos" ADD CONSTRAINT "historial_activos_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;
