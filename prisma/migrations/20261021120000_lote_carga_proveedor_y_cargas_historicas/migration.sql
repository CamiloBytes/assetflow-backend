-- Estado de una carga histórica de diademas por Excel.
CREATE TYPE "EstadoCargaHistorica" AS ENUM ('EN_ESPERA', 'EN_PROCESO', 'CARGADO', 'ERROR');

-- El lote de carga histórica ahora se enlaza al proveedor de carga histórica (NIT 900.532.450-9).
ALTER TABLE "lotes_carga" ADD COLUMN "id_proveedor" INTEGER;

ALTER TABLE "lotes_carga"
  ADD CONSTRAINT "lotes_carga_id_proveedor_fkey"
  FOREIGN KEY ("id_proveedor") REFERENCES "proveedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Registro y avance de cada carga histórica lanzada por Excel.
CREATE TABLE "cargas_historicas" (
  "id" INTEGER NOT NULL,
  "numero_lote" INTEGER NOT NULL,
  "nombre_archivo" TEXT,
  "estado" "EstadoCargaHistorica" NOT NULL DEFAULT 'EN_ESPERA',
  "mensaje_error" TEXT,
  "resumen" JSONB,
  "rutas_reporte" JSONB,
  "id_usuario" INTEGER,
  "fecha_inicio" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fecha_fin" TIMESTAMP(3),
  CONSTRAINT "cargas_historicas_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "cargas_historicas"
  ADD CONSTRAINT "cargas_historicas_id_usuario_fkey"
  FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE SEQUENCE "cargas_historicas_id_seq";
ALTER SEQUENCE "cargas_historicas_id_seq" OWNED BY "cargas_historicas"."id";
ALTER TABLE "cargas_historicas" ALTER COLUMN "id" SET DEFAULT nextval('cargas_historicas_id_seq');
