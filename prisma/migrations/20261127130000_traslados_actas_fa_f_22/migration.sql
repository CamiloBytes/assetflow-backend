-- Instantáneas documentales del formato FA-F-22 (salida y entrada de un traslado). Aditivo y
-- nullable: los traslados anteriores quedan sin datos y su descarga responde 409.
ALTER TABLE "traslados_activos" ADD COLUMN "acta_salida" JSONB;
ALTER TABLE "traslados_activos" ADD COLUMN "acta_entrada" JSONB;
