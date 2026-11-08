-- Bloqueo temporal de activos mientras se asignan (una fila por activo).
CREATE TABLE "reservas_activo" (
    "id" SERIAL NOT NULL,
    "id_activo" INTEGER NOT NULL,
    "id_usuario" INTEGER NOT NULL,
    "expira_en" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservas_activo_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reservas_activo_id_activo_key" ON "reservas_activo"("id_activo");
CREATE INDEX "reservas_activo_expira_en_idx" ON "reservas_activo"("expira_en");

ALTER TABLE "reservas_activo" ADD CONSTRAINT "reservas_activo_id_activo_fkey" FOREIGN KEY ("id_activo") REFERENCES "activos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reservas_activo" ADD CONSTRAINT "reservas_activo_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE CASCADE ON UPDATE CASCADE;
