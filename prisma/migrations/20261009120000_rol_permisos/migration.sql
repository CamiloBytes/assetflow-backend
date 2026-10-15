-- Permisos configurables por rol. La tabla se siembra al arrancar la app (PermisosService) con los
-- valores por defecto del catálogo mientras esté vacía.
CREATE TABLE "rol_permisos" (
    "id" SERIAL NOT NULL,
    "id_rol" INTEGER NOT NULL,
    "capacidad" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rol_permisos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rol_permisos_id_rol_capacidad_key" ON "rol_permisos"("id_rol", "capacidad");

ALTER TABLE "rol_permisos" ADD CONSTRAINT "rol_permisos_id_rol_fkey" FOREIGN KEY ("id_rol") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
