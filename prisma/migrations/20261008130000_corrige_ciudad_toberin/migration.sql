-- Corrección de dato: la sede TOBERIN está en BOGOTA, no en CALI (la migración
-- 20261005120500_sedes_y_checklists la sembró con ciudad 'CALI' por error).
--
-- Solo se corrige `sedes.ciudad`. Los alias se dejan intactos a propósito, incluido 'TOBERIN CALI':
-- es una forma de escritura que ya apareció en los datos históricos y borrarla haría que esas
-- filas dejaran de resolver a su sede. El alias es texto de entrada, no la ciudad de la sede.
--
-- El WHERE exige ciudad = 'CALI': si alguien ya la corrigió a mano, esto no la pisa.

UPDATE "sedes"
SET "ciudad" = 'BOGOTA',
    "update_up" = CURRENT_TIMESTAMP
WHERE "codigo" = 'TOBERIN'
  AND "ciudad" = 'CALI';
