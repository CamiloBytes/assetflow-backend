-- Inserta la fila EN_REVISION en "estados". Necesaria para que
-- tx.estado.findUniqueOrThrow({ where: { nombreEstado: 'EN_REVISION' } }) funcione (usado por
-- AsignacionesService.devolver() y SolicitudesService al resolver una Solicitud tipo REVISION).
-- Va en migración separada por la misma razón que el rol TECNICO_II: Postgres no permite usar
-- un valor de enum recién agregado (EstadoActivo.EN_REVISION) en la misma transacción en la que
-- se agregó.
INSERT INTO "estados" ("nombre_estado")
VALUES ('EN_REVISION')
ON CONFLICT ("nombre_estado") DO NOTHING;
