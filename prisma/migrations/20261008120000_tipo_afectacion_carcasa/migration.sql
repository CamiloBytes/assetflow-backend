-- Flujo de preguntas de devolución: se agrega "carcasa rota" como tipo de daño físico.
-- Va en su propia migración: un ALTER TYPE ... ADD VALUE no puede usar el valor nuevo en la misma
-- transacción en que se crea (mismo criterio que las migraciones de TipoMovimiento).

-- AlterEnum
ALTER TYPE "TipoAfectacion" ADD VALUE 'CARCASA_ROTA';
