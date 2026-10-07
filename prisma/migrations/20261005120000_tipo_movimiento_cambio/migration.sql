-- Tipo de movimiento: se AGREGA CAMBIO, no se renombra ASIGNACION -> ENTREGA.
--
-- Decisión deliberada: "ASIGNACION" ya está escrito en las filas de `actas` existentes y en el
-- contrato que consume el frontend actual. Renombrar el valor del enum (ALTER TYPE ... RENAME
-- VALUE, disponible desde PG10) obligaría a migrar datos y a romper clientes en producción sin
-- ganancia real: la UI puede rotular ASIGNACION como "Entrega" sin tocar el dominio.
--
-- Los dos valores nuevos se agregan en migraciones separadas del resto porque un ALTER TYPE
-- ... ADD VALUE no puede usar el valor nuevo en la misma transacción en que se crea (mismo
-- criterio que usaron las migraciones del ciclo de vida de devoluciones).

-- AlterEnum
ALTER TABLE "actas" ALTER COLUMN "tipo_movimiento" TYPE "TipoMovimiento";

-- AlterEnum
ALTER TYPE "TipoMovimiento" ADD VALUE 'CAMBIO';

-- AlterEnum
ALTER TYPE "TipoOperacionActa" ADD VALUE 'CAMBIO';