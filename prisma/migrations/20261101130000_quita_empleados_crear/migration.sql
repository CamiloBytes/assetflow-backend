-- Se elimina el alta manual de empleados (POST /empleados): solo entran por la sincronización con la
-- base de datos de empleados. La capacidad EMPLEADOS_CREAR deja de existir en el catálogo; se limpian
-- las filas que la concedían a roles o la negaban a usuarios para que no queden claves huérfanas.
DELETE FROM "rol_permisos" WHERE "capacidad" = 'EMPLEADOS_CREAR';
DELETE FROM "usuario_permisos_denegados" WHERE "capacidad" = 'EMPLEADOS_CREAR';
