INSERT INTO rol_permisos (id_rol, capacidad)
SELECT id, 'DESCUENTOS_VER_HISTORIAL'
FROM roles
WHERE nombre = 'TECNICO'
ON CONFLICT (id_rol, capacidad) DO NOTHING;
