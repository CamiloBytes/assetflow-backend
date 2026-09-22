-- CreateEnum
CREATE TYPE "ClasificacionMovimiento" AS ENUM ('DEVOLUCION_OK', 'DANO_FISICO', 'DESGASTE_USO', 'DEFECTO', 'PERDIDA', 'SIN_DEVOLUCION', 'DESCUENTO_YA_REALIZADO', 'PENDIENTE_REVISION');

-- AlterTable
ALTER TABLE "asignaciones" ADD COLUMN     "clasificacion_observacion" "ClasificacionMovimiento";

-- AlterTable
ALTER TABLE "empleados" ADD COLUMN     "ciudad" TEXT,
ADD COLUMN     "fecha_contratacion" TIMESTAMP(3),
ADD COLUMN     "id_employee_request" TEXT,
ADD COLUMN     "sede" TEXT,
ADD COLUMN     "winuser" TEXT;
