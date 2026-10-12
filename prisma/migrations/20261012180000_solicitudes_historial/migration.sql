-- Nueva capacidad SOLICITUDES_VER_HISTORIAL (PermisosService solo siembra con la tabla vacía).
INSERT INTO "rol_permisos" ("id_rol", "capacidad")
SELECT r."id", 'SOLICITUDES_VER_HISTORIAL' FROM "roles" r WHERE r."nombre" IN ('ADMIN_ACTIVOS_TI', 'ADMIN_SISTEMA')
ON CONFLICT ("id_rol", "capacidad") DO NOTHING;
