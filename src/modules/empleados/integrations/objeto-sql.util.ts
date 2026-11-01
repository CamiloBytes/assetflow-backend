import { BadRequestException } from '@nestjs/common';

/** Vista de la que se leen los empleados cuando RRHH_SQL_OBJETO no está definida. */
export const OBJETO_SQL_EMPLEADOS_DEFECTO = '[assesflow].[vw_employees_app_assesflow]';

const PARTE = /^\[?([A-Za-z0-9_]+)\]?$/;

/**
 * Valida y normaliza el nombre de la tabla/vista de empleados ("esquema.objeto" o "bd.esquema.objeto",
 * con o sin corchetes) y lo devuelve entre corchetes. Va interpolado en la consulta (T-SQL no admite
 * parametrizar identificadores), así que solo se aceptan letras, dígitos y guion bajo.
 */
export function normalizarObjetoSql(valor: string): string {
  const partes = valor.trim().split('.');
  if (partes.length < 1 || partes.length > 3) throw new BadRequestException('RRHH_SQL_OBJETO no es un nombre de tabla/vista válido.');
  return partes
    .map((parte) => {
      const m = PARTE.exec(parte);
      if (!m) throw new BadRequestException('RRHH_SQL_OBJETO no es un nombre de tabla/vista válido.');
      return `[${m[1]}]`;
    })
    .join('.');
}
