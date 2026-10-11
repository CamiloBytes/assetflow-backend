-- Capacidades del rol que se le quitan a un usuario concreto (permiso efectivo = rol - denegados).
CREATE TABLE "usuario_permisos_denegados" (
    "id" SERIAL NOT NULL,
    "id_usuario" INTEGER NOT NULL,
    "capacidad" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuario_permisos_denegados_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "usuario_permisos_denegados_id_usuario_capacidad_key" ON "usuario_permisos_denegados"("id_usuario", "capacidad");

ALTER TABLE "usuario_permisos_denegados" ADD CONSTRAINT "usuario_permisos_denegados_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE CASCADE ON UPDATE CASCADE;
