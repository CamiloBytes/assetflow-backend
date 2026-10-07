-- Consecutivo de operación (MOV-AAAA-NNNNNN), una fila por año.
--
-- El codigo se arma en el servicio con el año y la secuencia guardados AQUÍ como enteros, en vez
-- de con un MAX(...) sobre el texto de los códigos ya emitidos. Con regex, un único código mal
-- escrito (o escrito a mano) haría fallar el cast ::int y dejaría el sistema sin poder asignar
-- una operación nueva: por eso existe esta tabla.

-- CreateTable
CREATE TABLE "consecutivos_operaciones" (
    "id" SERIAL NOT NULL,
    "anio" INTEGER NOT NULL,
    "secuencia" INTEGER NOT NULL DEFAULT 0,
    "update_up" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consecutivos_operaciones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "consecutivos_operaciones_anio_key" ON "consecutivos_operaciones"("anio");
