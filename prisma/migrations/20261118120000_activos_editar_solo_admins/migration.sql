-- Los técnicos (TECNICO y TECNICO_II) ya no corrigen placa, serial ni valor de un activo
-- (ACTIVOS_EDITAR queda solo para ADMIN_SISTEMA y ADMIN_ACTIVOS_TI). Se retira la capacidad que la
-- migración 20261101120000 les había dado en las BD ya pobladas. Idempotente.
DELETE FROM "rol_permisos"
WHERE "capacidad" = 'ACTIVOS_EDITAR'
  AND "id_rol" IN (SELECT "id" FROM "roles" WHERE "nombre" IN ('TECNICO', 'TECNICO_II'));
