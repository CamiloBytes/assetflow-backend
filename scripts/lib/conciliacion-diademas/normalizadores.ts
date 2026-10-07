/**
 * Normalizadores puros (sin dependencias de Prisma/Excel) usados tanto por el lector de Excel
 * como por el motor de conciliación. Extraídos y ampliados de scripts/import-historico-diademas.ts
 * (comportamiento verificado contra los archivos reales — ver reporte de análisis en la
 * conversación de diseño, no repetido aquí para no duplicar documentación).
 */

export function limpiar(valor: unknown): string {
  return (valor ?? '').toString().trim();
}

export function limpiarONull(valor: unknown): string | null {
  const v = limpiar(valor);
  if (!v || v.toUpperCase() === 'N/A' || v.toUpperCase() === 'NA') return null;
  return v;
}

/**
 * Punto 5 del requerimiento: "1.234.567" / "1234567.0" / " 1234567 " -> "1234567". Igual regla
 * que ExcelEmpleadosService.normalizarIdentificacion (no exportada de ese módulo, se duplica
 * aquí a propósito para no acoplar scripts/ a src/modules/empleados). Se usa SOLO para
 * emparejar/agrupar; el valor mostrado/guardado sigue siendo el original.
 */
export function normalizarCedula(valor: unknown): string {
  const texto = limpiar(valor);
  const soloDigitos = texto.replace(/\D/g, '');
  const sinCeros = soloDigitos.replace(/^0+/, '');
  return sinCeros || soloDigitos || texto.toUpperCase();
}

// Nomenclaturas confirmadas por el negocio para placas de diadema. Van de la más específica a la
// más general: "15281001" es la excepción de la marca Jabra (ej. "15281001-1774"); "1528" es la
// nomenclatura general (ej. "1528-40131"); "EC" es otra serie confirmada (ej. "EC-000613"). Se
// busca primero la más específica porque "15281001" también empieza por "1528" y quedaría mal
// clasificada si se buscara al revés.
const FAMILIAS_PLACA_DIADEMA = ['15281001', '1528', 'EC'];

/**
 * Unifica TODAS las variantes de separador encontradas en los Excel para el mismo identificador
 * físico: guion ("1528-39147"), comilla simple/acento agudo ("1528'39147", autocorrección de
 * Excel sobre "-") y sin separador ("152839147", "todo pegado") son la MISMA placa (confirmado en
 * los datos reales: los tres formatos conviven en la misma columna, a veces para la misma
 * unidad — y confirmado por el negocio: la causa es gente digitando distinto, no unidades
 * distintas). Este es el valor que se usa tanto para EMPAREJAR como para lo que finalmente se
 * guarda como `numeroActivo` — a diferencia de otros campos "normalizados" de este módulo, aquí
 * el objetivo es corregir el dato, no solo compararlo, para no crear un Activo repetido por cada
 * forma distinta en que alguien tecleó la misma placa. El valor tal cual vino del Excel se
 * conserva aparte en `placaOriginal` (ver tipos.ts) para trazabilidad, pero nunca se guarda como
 * identificador del sistema.
 *
 * Solo se reformatea cuando el valor coincide con una nomenclatura de diadema CONOCIDA (1528 /
 * 15281001): cualquier otro identificador (otro tipo de equipo, o un placeholder de pruebas como
 * "QA-UI-TEST-0002") se deja exactamente como vino (solo mayúsculas/espacios), porque el negocio
 * no confirmó su formato y no corresponde inventarlo.
 *
 * `marca` (opcional) habilita una corrección adicional específica de Jabra — ver
 * corregirTyposConocidos(); sin ella, esa corrección puntual simplemente no se aplica.
 *
 * "N/A"/"NA"/vacío -> null (sin placa, nunca se inventa una).
 */
export function normalizarPlaca(valor: unknown, marca?: string | null): string | null {
  const original = limpiar(valor);
  if (!original) return null;
  const enMayusculas = original.toUpperCase();
  if (enMayusculas === 'N/A' || enMayusculas === 'NA') return null;

  let soloAlfanumerico = enMayusculas.replace(/[^A-Z0-9]/g, '');
  if (!soloAlfanumerico) return null;
  soloAlfanumerico = corregirTyposConocidos(soloAlfanumerico, marca);

  return formatearPlacaCanonica(soloAlfanumerico) ?? enMayusculas;
}

// Un único caso confirmado (existe la contraparte correcta "15281001-1823" con el mismo sufijo):
// a alguien se le coló un "5" de más tecleando "15281001". No es un patrón general — solo se
// corrige esta cadena exacta, no se generaliza una regla sin más evidencia.
const CORRECCIONES_PLACA_PUNTUALES: Record<string, string> = {
  '1525810011823': '152810011823',
};

function corregirTyposConocidos(soloAlfanumerico: string, marca?: string | null): string {
  if (CORRECCIONES_PLACA_PUNTUALES[soloAlfanumerico]) {
    return CORRECCIONES_PLACA_PUNTUALES[soloAlfanumerico];
  }

  // El negocio confirmó que TODA diadema (salvo las excepciones Jabra/EC) empieza por "1528" —
  // así que cualquier prefijo numérico a un solo error de digitación de distancia (sustitución,
  // transposición de dos dígitos adyacentes, o un dígito de menos) casi seguro es un typo de
  // "1528", no una placa distinta. Confirmado con varios casos reales: "1258..." (transposición),
  // "1525..." (sustitución del 4° dígito), "152..." (falta el "8"). Se corrige siempre, antes de
  // reconocer la familia.
  const prefijoCorregido = corregirPrefijo1528(soloAlfanumerico);
  if (prefijoCorregido) return prefijoCorregido;

  // Jabra usa "15281001-XXXX" (sufijo de 4 dígitos); confirmado por el negocio que a veces se
  // digita sin el "1001" de en medio, quedando como el genérico "1528-XXXX" de 4 dígitos. Esto
  // SOLO aplica cuando la marca es Jabra: un sufijo de 4 dígitos con prefijo "1528" es un formato
  // legítimo y distinto para otras marcas (confirmado: Logitech/XKIM también lo usan), así que
  // sin la marca no hay forma de distinguir un typo de una placa genérica real.
  const esJabra = (marca ?? '').toUpperCase().includes('JABRA');
  if (esJabra && /^1528\d{4}$/.test(soloAlfanumerico)) {
    return `15281001${soloAlfanumerico.slice(4)}`;
  }

  return soloAlfanumerico;
}

const PREFIJO_ESPERADO = '1528';
// Largo de sufijo dominante y confirmado en los datos reales para la nomenclatura general (ej.
// "1528-38524", "1528-40131"): se usa como único criterio de desambiguación. Con esta condición,
// la corrección por sustitución/transposición (consume 4 caracteres de prefijo) y la corrección
// por dígito faltante (consume 3) NUNCA pueden dar sufijo de largo 5 al mismo tiempo para una
// misma cadena (longitudes de entrada distintas para cada caso) — así que nunca hay ambigüedad
// entre las dos, y si ninguna de las dos calza en 5, no se adivina.
const LARGO_SUFIJO_ESPERADO = 5;

/**
 * Busca, al principio de la cadena, un prefijo numérico a distancia de edición 1 de "1528"
 * (sustitución de un dígito, transposición de dos dígitos adyacentes, o un dígito faltante) tal
 * que lo que queda después tenga el largo de sufijo esperado, y lo reemplaza por "1528". Sin esa
 * condición de largo no se corrige nada — mejor dejar una placa rara sin tocar que adivinar mal
 * (ver puntos 13/30 del requerimiento). Devuelve null si "1528" ya está presente o si no hay
 * ningún candidato que cumpla.
 */
function corregirPrefijo1528(soloAlfanumerico: string): string | null {
  if (soloAlfanumerico.startsWith(PREFIJO_ESPERADO)) return null; // ya es correcto

  // Candidato de 4 dígitos (sustitución o transposición): mismo largo que "1528".
  const candidato4 = soloAlfanumerico.slice(0, PREFIJO_ESPERADO.length);
  const sufijo4 = soloAlfanumerico.slice(PREFIJO_ESPERADO.length);
  if (
    /^\d{4}$/.test(candidato4) &&
    sufijo4.length === LARGO_SUFIJO_ESPERADO &&
    esSustitucionOTransposicionUnica(candidato4, PREFIJO_ESPERADO)
  ) {
    return PREFIJO_ESPERADO + sufijo4;
  }

  // Candidato de 3 dígitos (falta un dígito): "1528" sin uno de sus 4 caracteres.
  const candidato3 = soloAlfanumerico.slice(0, PREFIJO_ESPERADO.length - 1);
  const sufijo3 = soloAlfanumerico.slice(PREFIJO_ESPERADO.length - 1);
  if (
    /^\d{3}$/.test(candidato3) &&
    sufijo3.length === LARGO_SUFIJO_ESPERADO &&
    esBorradoDeUnDigito(candidato3, PREFIJO_ESPERADO)
  ) {
    return PREFIJO_ESPERADO + sufijo3;
  }

  return null;
}

/** true si `a` y `b` (mismo largo) difieren en exactamente un carácter, o en una transposición de dos adyacentes. */
function esSustitucionOTransposicionUnica(a: string, b: string): boolean {
  const diffs: number[] = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diffs.push(i);
  }
  if (diffs.length === 1) return true;
  if (diffs.length === 2 && diffs[1] === diffs[0] + 1) {
    const [i, j] = diffs;
    return a[i] === b[j] && a[j] === b[i];
  }
  return false;
}

/** true si `candidato` es `referencia` con exactamente uno de sus caracteres eliminado. */
function esBorradoDeUnDigito(candidato: string, referencia: string): boolean {
  for (let i = 0; i < referencia.length; i++) {
    if (referencia.slice(0, i) + referencia.slice(i + 1) === candidato) return true;
  }
  return false;
}

/**
 * "152840131" / "1528-40131" / "1528'40131" -> "1528-40131". "15281001-1774" (Jabra) se respeta
 * con su propio prefijo de 8 dígitos, nunca se confunde con el genérico de 4. "EC000613" ->
 * "EC-000613". Solo se reconoce como esa familia si, después del prefijo, lo que queda son puros
 * dígitos (evita que algo como "ECXYZ" se trate como si fuera la serie EC). Devuelve null si no
 * coincide con ninguna nomenclatura conocida (el llamador conserva el valor original en ese caso).
 */
function formatearPlacaCanonica(soloAlfanumerico: string): string | null {
  const prefijo = FAMILIAS_PLACA_DIADEMA.find((p) => {
    if (!soloAlfanumerico.startsWith(p) || soloAlfanumerico.length <= p.length) return false;
    return /^\d+$/.test(soloAlfanumerico.slice(p.length));
  });
  return prefijo ? `${prefijo}-${soloAlfanumerico.slice(prefijo.length)}` : null;
}

export function normalizarSede(valor: unknown): string {
  return limpiar(valor).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function parsePrecio(valor: unknown): number | null {
  const digitos = limpiar(valor).replace(/[^\d]/g, '');
  if (!digitos) return null;
  return parseInt(digitos, 10);
}

const ANIO_MIN = 2000;
const ANIO_MAX = new Date().getFullYear() + 1;

/**
 * Formato real encontrado: texto "M/D/YY" en la columna FECHA (ej. "10/17/24"), y por separado
 * DIA/MES/AÑO2 numéricos en columnas propias. Se acepta cualquiera de las dos formas. Rechaza
 * fechas fuera de un rango razonable (se encontró al menos una fecha corrupta en los datos
 * reales que parseaba a un año absurdo) devolviendo null en vez de inventar una fecha.
 */
export function construirFecha(dia: unknown, mes: unknown, anio: unknown): Date | null {
  const d = parseInt(limpiar(dia), 10);
  const m = parseInt(limpiar(mes), 10);
  let y = parseInt(limpiar(anio), 10);
  if (!d || !m || !y) return null;
  if (y < 100) y += y < 50 ? 2000 : 1900;
  if (y < ANIO_MIN || y > ANIO_MAX) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/**
 * Respaldo cuando DIA/MES/AÑO2 vienen vacíos (confirmado en datos reales: ocurre en varias filas
 * de ambos archivos) pero la columna FECHA sí trae el texto "M/D/YY" completo (ej. "12/4/24").
 */
export function parseFechaTexto(valor: unknown): Date | null {
  const texto = limpiar(valor);
  const m = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  return construirFecha(m[2], m[1], m[3]);
}

/** Combina varios textos opcionales en observaciones/motivos legibles, ignorando vacíos. */
export function combinarTextos(...partes: (string | null | undefined)[]): string | null {
  const limpio = partes.map((p) => (p ? p.trim() : '')).filter(Boolean);
  return limpio.length ? limpio.join(' | ') : null;
}

export function notaTecnico(nombre: string | null, documento: string | null, cargo: string | null): string | null {
  if (!nombre && !documento) return null;
  const partes = [nombre, documento ? `CC ${documento}` : null, cargo].filter(Boolean);
  return `Técnico histórico: ${partes.join(' - ')}`;
}
