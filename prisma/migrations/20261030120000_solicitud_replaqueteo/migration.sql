-- Solicitud de replaqueteo: la unidad espera una placa del área encargada y, al aprobarse,
-- ADMIN_ACTIVOS_TI registra la placa (nueva o la misma).
ALTER TYPE "TipoSolicitud" ADD VALUE 'REPLAQUETEO';

ALTER TABLE "solicitudes" ADD COLUMN "placa_anterior" TEXT;
ALTER TABLE "solicitudes" ADD COLUMN "placa_nueva" TEXT;
