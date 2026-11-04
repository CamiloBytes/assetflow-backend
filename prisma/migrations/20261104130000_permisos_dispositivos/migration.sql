-- /diademas pasa a /dispositivos (sirve también para YubiKey): las capacidades DIADEMAS_* se
-- renombran a DISPOSITIVOS_*. Se conservan las filas existentes (roles y denegaciones por usuario).
UPDATE "rol_permisos" SET "capacidad" = REPLACE("capacidad", 'DIADEMAS_', 'DISPOSITIVOS_')
WHERE "capacidad" IN ('DIADEMAS_CREAR', 'DIADEMAS_IMPORTAR', 'DIADEMAS_REPORTAR_REAPARICION', 'DIADEMAS_CARGA_HISTORICA');

UPDATE "usuario_permisos_denegados" SET "capacidad" = REPLACE("capacidad", 'DIADEMAS_', 'DISPOSITIVOS_')
WHERE "capacidad" IN ('DIADEMAS_CREAR', 'DIADEMAS_IMPORTAR', 'DIADEMAS_REPORTAR_REAPARICION', 'DIADEMAS_CARGA_HISTORICA');
