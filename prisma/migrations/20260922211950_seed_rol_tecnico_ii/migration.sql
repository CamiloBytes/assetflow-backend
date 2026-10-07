-- Inserta el rol TECNICO_II. Va en migración separada porque Postgres no permite usar un valor
-- de enum recién agregado (RolNombre.TECNICO_II, migración anterior) dentro de la misma
-- transacción en la que se agregó.
INSERT INTO "roles" ("nombre", "descripcion", "create_up", "update_up")
VALUES ('TECNICO_II', 'Aprobación de primer nivel de bajas/descuentos/revisiones generadas por devoluciones irregulares; mismos permisos operativos que TECNICO', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("nombre") DO NOTHING;
