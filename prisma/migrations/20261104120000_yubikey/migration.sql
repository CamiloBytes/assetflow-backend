-- YubiKey: mismo ciclo de vida y acta que las diademas, con su propia categoría y tipo de acta.
ALTER TYPE "TipoActivoActa" ADD VALUE IF NOT EXISTS 'YUBIKEY';

INSERT INTO "categorias_activo" ("nombre_categoria", "descripcion")
VALUES ('YubiKey', 'Llaves de seguridad YubiKey (placa EC-Y00000)')
ON CONFLICT ("nombre_categoria") DO NOTHING;
