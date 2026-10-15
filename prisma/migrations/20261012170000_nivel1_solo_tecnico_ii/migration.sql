-- La revisión de Nivel 1 es de TECNICO_II; ADMIN_ACTIVOS_TI solo ve lo que ya pasó ese nivel.
DELETE FROM "rol_permisos"
WHERE "capacidad" = 'SOLICITUDES_APROBAR_NIVEL1'
  AND "id_rol" IN (SELECT "id" FROM "roles" WHERE "nombre" = 'ADMIN_ACTIVOS_TI');
