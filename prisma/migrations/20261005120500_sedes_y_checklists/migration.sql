-- Catálogo de sedes + checklist por sede.
--
-- Decisión estructural: este catálogo es ADITIVO. NO se tocan Empleado.sede, LoteCarga.sede ni
-- ActaDocumento.sede, que hoy guardan texto libre y sucio (y ~9.7k NULLs). La razón es que esos
-- valores no son todos sedes ni son consistentes entre tablas:
--
--   empleados.sede     CALLE 77 x9907 · CALLE 77-2 x5378 · CRA 22 x5132 · (null) x9755
--                       VIA 40 2 x2164 · CALLE 72 x842 · CRA 51B x338 · CRA 52 x126
--                       BYTEFLOW x86 · 772 x10
--   actas_documentos   CALLE 77 x40 · 771 x14 · CALLE 771 x8 · 772 x8 · CALLE 77-2 x5
--                       BOGOTA x3 · Bogota x6 · CALLE 77-1 x1 · TEMPORAL x2
--
-- Convertir esas columnas a FK obligaría a decidir qué es una sede y qué no lo es ("TEMPORAL" no
-- lo es; "CALLE 77" es una calle, no "77-1"). Con el catálogo se normaliza al LEER mediante
-- SedeAlias y los datos originales quedan intactos.

-- CreateTable
CREATE TABLE "sedes" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "ciudad" TEXT,
    "estado" BOOLEAN NOT NULL DEFAULT true,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sedes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sedes_alias" (
    "id" SERIAL NOT NULL,
    "alias" TEXT NOT NULL,
    "id_sede" INTEGER NOT NULL,

    CONSTRAINT "sedes_alias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_sedes" (
    "id" SERIAL NOT NULL,
    "id_sede" INTEGER NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "id_usuario" INTEGER NOT NULL,
    "estado" "EstadoChecklistSede" NOT NULL DEFAULT 'ABIERTO',
    "observaciones" TEXT,
    "codigo_operacion" TEXT,
    "create_up" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checklist_sedes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_sede_items" (
    "id" SERIAL NOT NULL,
    "id_checklist_sede" INTEGER NOT NULL,
    "tipo_item" "TipoItemChecklistSede" NOT NULL,
    "resultado" "ResultadoItemChecklist" NOT NULL DEFAULT 'PENDIENTE',
    "observacion" TEXT,
    "cantidad_detectada" INTEGER,
    "id_usuario" INTEGER,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checklist_sede_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sedes_codigo_key" ON "sedes"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "sedes_alias_alias_key" ON "sedes_alias"("alias");

-- CreateIndex
CREATE INDEX "sedes_alias_id_sede_idx" ON "sedes_alias"("id_sede");

-- CreateIndex
CREATE INDEX "checklist_sedes_id_sede_fecha_idx" ON "checklist_sedes"("id_sede", "fecha");

-- CreateIndex
CREATE INDEX "checklist_sedes_estado_idx" ON "checklist_sedes"("estado");

-- CreateIndex
CREATE UNIQUE INDEX "checklist_sedes_codigo_operacion_key" ON "checklist_sedes"("codigo_operacion");

-- CreateIndex
CREATE UNIQUE INDEX "checklist_sede_items_id_checklist_sede_tipo_item_key" ON "checklist_sede_items"("id_checklist_sede", "tipo_item");

-- CreateIndex
CREATE INDEX "checklist_sede_items_tipo_item_resultado_idx" ON "checklist_sede_items"("tipo_item", "resultado");

-- AddForeignKey
ALTER TABLE "sedes_alias" ADD CONSTRAINT "sedes_alias_id_sede_fkey" FOREIGN KEY ("id_sede") REFERENCES "sedes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_sedes" ADD CONSTRAINT "checklist_sedes_id_sede_fkey" FOREIGN KEY ("id_sede") REFERENCES "sedes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_sedes" ADD CONSTRAINT "checklist_sedes_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_sede_items" ADD CONSTRAINT "checklist_sede_items_id_checklist_sede_fkey" FOREIGN KEY ("id_checklist_sede") REFERENCES "checklist_sedes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_sede_items" ADD CONSTRAINT "checklist_sede_items_id_usuario_fkey" FOREIGN KEY ("id_usuario") REFERENCES "usuarios_sistema"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Sedes canónicas. Solo las tres confirmadas por el negocio (77-1, 77-2, TOBERIN).
-- Los alias se guardan NORMALIZADOS (mayúsculas, sin tildes, sin espacios sobrantes) porque
-- SedeService normaliza la entrada con la misma regla antes de buscar: así "Bogota", "BOGOTÁ" y
-- " bogota " resuelven al mismo registro sin depender de cómo se haya escrito.
INSERT INTO "sedes" ("codigo", "nombre", "ciudad", "create_up", "update_up") VALUES
    ('77-1', 'Calle 77 - 1', 'BARRANQUILLA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('77-2', 'Calle 77 - 2', 'BARRANQUILLA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('TOBERIN', 'Tobérín', 'CALI', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- Alias de las sedes canónicas que YA aparecen escritas en las columnas de texto.
INSERT INTO "sedes_alias" ("alias", "id_sede") VALUES
    ('CALLE 77-1', (SELECT id FROM "sedes" WHERE "codigo" = '77-1')),
    ('CALLE 771',  (SELECT id FROM "sedes" WHERE "codigo" = '77-1')),
    ('771',        (SELECT id FROM "sedes" WHERE "codigo" = '77-1')),
    ('77 1',       (SELECT id FROM "sedes" WHERE "codigo" = '77-1')),
    ('CALLE 77-2', (SELECT id FROM "sedes" WHERE "codigo" = '77-2')),
    ('772',        (SELECT id FROM "sedes" WHERE "codigo" = '77-2')),
    ('77 2',       (SELECT id FROM "sedes" WHERE "codigo" = '77-2')),
    ('CALLE 77 #2', (SELECT id FROM "sedes" WHERE "codigo" = '77-2')),
    ('TOBERIN',    (SELECT id FROM "sedes" WHERE "codigo" = 'TOBERIN')),
    ('TOBERÍN',    (SELECT id FROM "sedes" WHERE "codigo" = 'TOBERIN')),
    ('TOBERIN CALI', (SELECT id FROM "sedes" WHERE "codigo" = 'TOBERIN'));

-- NOTA DELIBERADA: no se crea alias para "CALLE 77", "CRA 22", "CRA 51B", "CRA 52", "CALLE 72",
-- "VIA 40 2", "ZONA FRANCA", "BYTEFLOW", "BOGOTA"/"Bogota" ni "TEMPORAL".
--  - "CALLE 77" (9907 empleados) es la calle, no "77-1" ni "77-2": mapearla a cualquiera de las
--    dos sería inventar una equivalencia que el negocio no confirmó.
--  - "BOGOTA"/"Bogota" son ciudad, no sede, y conviven con sedes de Bogotá ("CRA 22",
--    "ZONA FRANCA") que tampoco están confirmadas.
--  - "TEMPORAL" no es una sede en absoluto (se envió por error como texto del consecutivo).
-- Esas sedes se agregan cuando el negocio las confirme; meanwhile quedan sin resolver en
-- SedeService.resolver() y eso es preferible a un alias equivocado.