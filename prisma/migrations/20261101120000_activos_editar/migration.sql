-- Capacidad ACTIVOS_EDITAR (corregir placa, serial y valor de un activo): por defecto todos los
-- roles operativos. La siembra solo corre con rol_permisos vacía, así que en una BD ya poblada
-- hay que insertarla aquí. Idempotente. INVITADO no la recibe (techo del catálogo).
INSERT INTO "rol_permisos" ("id_rol", "capacidad")
SELECT "id", 'ACTIVOS_EDITAR'
FROM "roles"
WHERE "nombre" IN ('ADMIN_SISTEMA', 'ADMIN_ACTIVOS_TI', 'TECNICO', 'TECNICO_II')
ON CONFLICT ("id_rol", "capacidad") DO NOTHING;
