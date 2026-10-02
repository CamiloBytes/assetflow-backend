-- AlterEnum (en migración aparte: Postgres no permite usar el valor nuevo en la misma transacción)
ALTER TYPE "TipoOperacionActa" ADD VALUE 'CARGA_TEMPORAL';
