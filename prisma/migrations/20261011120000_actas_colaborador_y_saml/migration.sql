-- Actas: colaborador dueño del acta (base del nombre "<documento>-<consecutivo>.pdf" y del listado).
ALTER TABLE "actas_documentos" ADD COLUMN "documento_colaborador" TEXT;
ALTER TABLE "actas_documentos" ADD COLUMN "nombre_colaborador" TEXT;
CREATE INDEX "actas_documentos_documento_colaborador_idx" ON "actas_documentos"("documento_colaborador");

-- Relleno de las actas ya generadas: idRegistro es el id de la asignación.
UPDATE "actas_documentos" d
SET "documento_colaborador" = e."identificacion", "nombre_colaborador" = e."nombre"
FROM "asignaciones" a
JOIN "empleados" e ON e."id" = a."id_empleado"
WHERE d."id_registro" = a."id" AND d."documento_colaborador" IS NULL;

-- Autenticación: LOCAL (contraseña) o SAML (SSO). Las cuentas existentes quedan LOCAL.
CREATE TYPE "ProveedorAuth" AS ENUM ('LOCAL', 'SAML');
ALTER TABLE "usuarios_sistema" ALTER COLUMN "password_hash" DROP NOT NULL;
ALTER TABLE "usuarios_sistema" ADD COLUMN "proveedor_auth" "ProveedorAuth" NOT NULL DEFAULT 'LOCAL';
ALTER TABLE "usuarios_sistema" ADD COLUMN "saml_name_id" TEXT;
CREATE UNIQUE INDEX "usuarios_sistema_saml_name_id_key" ON "usuarios_sistema"("saml_name_id");

-- Nueva capacidad ACTAS_LISTAR: PermisosService solo siembra con la tabla vacía, así que en una
-- BD existente hay que insertarla a mano. Por defecto solo ADMIN_ACTIVOS_TI.
INSERT INTO "rol_permisos" ("id_rol", "capacidad")
SELECT r."id", 'ACTAS_LISTAR' FROM "roles" r WHERE r."nombre" = 'ADMIN_ACTIVOS_TI'
ON CONFLICT ("id_rol", "capacidad") DO NOTHING;
