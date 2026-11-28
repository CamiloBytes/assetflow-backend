ALTER TYPE "EstadoActivo" ADD VALUE 'RESERVADO_TRASLADO';
ALTER TYPE "EstadoActivo" ADD VALUE 'EN_TRANSITO';
CREATE TYPE "EstadoTraslado" AS ENUM ('PENDIENTE_SALIDA','EN_TRANSITO','RECIBIDO','RECHAZADO','CANCELADO');
CREATE TABLE traslados_activos (
 id SERIAL PRIMARY KEY, codigo_operacion TEXT NOT NULL UNIQUE,
 id_sede_origen INTEGER NOT NULL REFERENCES sedes(id), id_sede_destino INTEGER NOT NULL REFERENCES sedes(id),
 estado "EstadoTraslado" NOT NULL DEFAULT 'PENDIENTE_SALIDA', motivo TEXT NOT NULL,
 id_solicitante INTEGER NOT NULL REFERENCES usuarios_sistema(id),
 id_autoriza INTEGER REFERENCES usuarios_sistema(id), id_recibe INTEGER REFERENCES usuarios_sistema(id), id_cierra INTEGER REFERENCES usuarios_sistema(id),
 fecha_solicitud TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, fecha_salida TIMESTAMP(3), fecha_recepcion TIMESTAMP(3), fecha_cierre TIMESTAMP(3), motivo_cierre TEXT,
 CONSTRAINT traslado_sedes_distintas CHECK(id_sede_origen <> id_sede_destino)
);
CREATE INDEX traslados_activos_estado_id_sede_origen_idx ON traslados_activos(estado,id_sede_origen);
CREATE INDEX traslados_activos_estado_id_sede_destino_idx ON traslados_activos(estado,id_sede_destino);
CREATE TABLE traslados_items (
 id SERIAL PRIMARY KEY, id_traslado INTEGER NOT NULL REFERENCES traslados_activos(id), id_activo INTEGER NOT NULL REFERENCES activos(id),
 numero_activo TEXT NOT NULL, serial TEXT, vigente BOOLEAN NOT NULL DEFAULT true,
 UNIQUE(id_traslado,id_activo)
);
CREATE INDEX traslados_items_id_activo_idx ON traslados_items(id_activo);
CREATE UNIQUE INDEX traslados_item_activo_vigente ON traslados_items(id_activo) WHERE vigente;
