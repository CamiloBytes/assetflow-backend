-- Sede principal por usuario (técnicos) y sedes de cobertura con nivel VER/EDITAR.
-- Aditiva: los usuarios actuales quedan sin sede hasta que ADMIN_SISTEMA se la asigne.
CREATE TYPE "NivelAccesoSede" AS ENUM ('VER', 'EDITAR');

ALTER TABLE "usuarios_sistema" ADD COLUMN "id_sede" INTEGER;
CREATE INDEX "usuarios_sistema_id_sede_idx" ON "usuarios_sistema"("id_sede");
ALTER TABLE "usuarios_sistema" ADD CONSTRAINT "usuarios_sistema_id_sede_fkey"
  FOREIGN KEY ("id_sede") REFERENCES "sedes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "usuario_sede_cobertura" (
    "id" SERIAL NOT NULL,
    "id_usuario" INTEGER NOT NULL,
    "id_sede" INTEGER NOT NULL,
    "nivel" "NivelAccesoSede" NOT NULL,
    "fecha_fin" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "usuario_sede_cobertura_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "usuario_sede_cobertura_id_usuario_id_sede_key" ON "usuario_sede_cobertura"("id_usuario", "id_sede");
CREATE INDEX "usuario_sede_cobertura_id_sede_idx" ON "usuario_sede_cobertura"("id_sede");
ALTER TABLE "usuario_sede_cobertura" ADD CONSTRAINT "usuario_sede_cobertura_id_usuario_fkey"
  FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "usuario_sede_cobertura" ADD CONSTRAINT "usuario_sede_cobertura_id_sede_fkey"
  FOREIGN KEY ("id_sede") REFERENCES "sedes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
