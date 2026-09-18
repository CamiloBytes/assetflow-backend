-- DropForeignKey
ALTER TABLE "activos" DROP CONSTRAINT "activos_id_tipo_activo_fkey";

-- AlterTable
ALTER TABLE "activos" DROP COLUMN "marca",
DROP COLUMN "modelo",
ALTER COLUMN "id_tipo_activo" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "activos" ADD CONSTRAINT "activos_id_tipo_activo_fkey" FOREIGN KEY ("id_tipo_activo") REFERENCES "tipos_activo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

