-- Salida de traslados en dos niveles: TECNICO_II (nivel 1) y luego ADMIN_ACTIVOS_TI (aprobación final).
-- Aditivo: los traslados existentes conservan su estado; las columnas nuevas son nullable.
ALTER TYPE "EstadoTraslado" ADD VALUE 'APROBADO_NIVEL_1' AFTER 'PENDIENTE_SALIDA';
ALTER TABLE "traslados_activos" ADD COLUMN "id_aprobador_nivel1" INTEGER;
ALTER TABLE "traslados_activos" ADD COLUMN "fecha_nivel1" TIMESTAMP(3);
ALTER TABLE "traslados_activos" ADD COLUMN "datos_salida" JSONB;
ALTER TABLE "traslados_activos" ADD CONSTRAINT "traslados_activos_id_aprobador_nivel1_fkey" FOREIGN KEY ("id_aprobador_nivel1") REFERENCES "usuarios_sistema"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
