-- Recuperar (reaparición de) una diadema dada de baja: solo TECNICO_II y ADMIN_ACTIVOS_TI.
DELETE FROM "rol_permisos"
WHERE "capacidad" = 'DIADEMAS_REPORTAR_REAPARICION'
  AND "id_rol" IN (SELECT "id" FROM "roles" WHERE "nombre" = 'TECNICO');
