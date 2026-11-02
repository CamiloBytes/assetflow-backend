-- Cada activo pertenece a una sede (cada sede maneja su propio stock; base del futuro traslado).

-- 1) Las tres sedes del negocio existen siempre. Idempotente: en una base donde ya están (o alguna
--    falta) solo se insertan las que faltan; no se pisa nada de lo existente.
INSERT INTO "sedes" ("codigo", "nombre", "ciudad", "create_up", "update_up") VALUES
    ('77-1', 'Calle 77 - 1', 'BARRANQUILLA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('77-2', 'Calle 77 - 2', 'BARRANQUILLA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('TOBERIN', 'Tobérín', 'BOGOTA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("codigo") DO NOTHING;

-- El alias del propio código (SedesService.resolverSede lo espera) y los ya conocidos.
INSERT INTO "sedes_alias" ("alias", "id_sede")
SELECT v.alias, s."id"
FROM (VALUES
    ('77-1', '77-1'), ('CALLE 77-1', '77-1'), ('CALLE 771', '77-1'), ('771', '77-1'), ('77 1', '77-1'),
    ('77-2', '77-2'), ('CALLE 77-2', '77-2'), ('772', '77-2'), ('77 2', '77-2'), ('CALLE 77 #2', '77-2'),
    ('TOBERIN', 'TOBERIN'), ('TOBERÍN', 'TOBERIN'), ('TOBERIN CALI', 'TOBERIN')
) AS v(alias, codigo)
JOIN "sedes" s ON s."codigo" = v.codigo
ON CONFLICT ("alias") DO NOTHING;

-- 2) Columna + FK + índice. Nullable: los activos que ya existen no tienen sede todavía.
ALTER TABLE "activos" ADD COLUMN "id_sede" INTEGER;
ALTER TABLE "activos" ADD CONSTRAINT "activos_id_sede_fkey"
    FOREIGN KEY ("id_sede") REFERENCES "sedes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "activos_id_sede_id_estado_idx" ON "activos"("id_sede", "id_estado");

-- 3) Relleno solo donde hay evidencia: la sede (texto) del lote de carga histórica del activo, si
--    coincide EXACTAMENTE con el código o un alias de una sede, sin distinguir mayúsculas, tildes ni
--    espacios sobrantes. Lo que no coincide queda en NULL y se completa a mano; no se adivina.
UPDATE "activos" a
SET "id_sede" = r."id_sede"
FROM "lotes_carga" l
JOIN (
    SELECT TRANSLATE(UPPER("alias"), 'ÁÉÍÓÚÜ', 'AEIOUU') AS texto, "id_sede" FROM "sedes_alias"
    UNION
    SELECT TRANSLATE(UPPER("codigo"), 'ÁÉÍÓÚÜ', 'AEIOUU'), "id" FROM "sedes"
) r ON r.texto = TRANSLATE(UPPER(BTRIM(l."sede")), 'ÁÉÍÓÚÜ', 'AEIOUU')
WHERE a."id_lote_carga" = l."id" AND a."id_sede" IS NULL;
