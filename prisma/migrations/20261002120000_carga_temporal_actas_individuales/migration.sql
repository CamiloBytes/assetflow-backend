-- Cada asesor tiene su propia acta IT-F-44: la carga ya no guarda firma ni acta agrupada.
ALTER TABLE "cargas_temporales" DROP CONSTRAINT "cargas_temporales_id_acta_documento_fkey";
DROP INDEX "cargas_temporales_id_acta_documento_key";
ALTER TABLE "cargas_temporales" DROP COLUMN "id_acta_documento";
ALTER TABLE "cargas_temporales" DROP COLUMN "ruta_firma_formador";
