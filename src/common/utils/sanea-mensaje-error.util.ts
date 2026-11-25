/**
 * Un mensaje de error interno no debe viajar al cliente: los de librerías del sistema y del ORM
 * traen rutas absolutas del servidor (`ENOENT: ... open '/srv/aqi/storage/...'`), nombres de tablas
 * y columnas, o fragmentos de SQL. `AllExceptionsFilter` ya protege el caso genérico, pero este
 * texto además se PERSISTE en `ActaDocumento.mensajeError` y se devuelve después desde
 * `GET /actas-generador/:id/archivo` y desde el detalle de la carga masiva, de modo que sobrevive
 * al reinicio del proceso y a cualquier filtro que se añada en el futuro.
 *
 * Este saneador deja pasar los mensajes que el propio backend escribe (son texto para el usuario,
 * sin detalle técnico) y sustituye por uno genérico cualquier cosa que huela a error de terceros.
 * El detalle real nunca se pierde: va al log del servidor junto con el id del registro.
 */
const PATRONES_DE_FUGA = [
  // Rutas absolutas POSIX y de Windows en cualquier parte del mensaje.
  /(?:^|[\s'"(=])\/[^\s'"),]{4,}/,
  /[A-Za-z]:\\[^\s'"),]{4,}/,
  // Nombres de archivo con extensión reveladora del stack del servidor.
  /\b[\w.-]+\.(?:js|ts|mjs|cjs|map|json|env|log)\b/,
  // ORM / SQL.
  /\b(?:prisma|SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN)\b/i,
  // Errores del motor de base de datos, que nombran tablas, columnas y constraints.
  /\b(?:relation|column|table|constraint|index|schema|value)\s+"[^"]+"/i,
  /\bdoes not exist\b|\bviolates\b|\bduplicate key\b/i,
  // Direcciones IPv4/IPv6, host:puerto y errores de conexión (Prisma/pg: "Can't reach database server at `ip:5432`").
  /\b\d{1,3}(?:\.\d{1,3}){3}\b/,
  /\[[0-9a-f:]{3,}\]|\b(?:[0-9a-f]{1,4}:){3,}[0-9a-f]{1,4}\b/i,
  /\b[\w-]+(?:\.[\w-]+)+:\d{2,5}\b/,
  /\b(?:database server|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|connection (?:refused|terminated|timed out)|can't reach|password authentication)\b/i,
  // Stack de Node.
  /\n\s+at\s|\bat\s+\w+\s*\(/,
  // Nombres de paquetes de node_modules.
  /\bnode_modules\b/,
];

export const MENSAJE_ERROR_INTERNO_GENERICO =
  'Ocurrió un error interno al procesar la operación. Contacta a soporte técnico e indica el identificador del registro.';

const LONGITUD_MAXIMA = 300;

/**
 * Devuelve un mensaje apto para persistir y devolver al cliente.
 * - Si no parece filtrar nada, se conserva (truncado): son mensajes escritos por el backend.
 * - Si parece un error de terceros, se reemplaza por el genérico.
 */
export function saneaMensajeErrorInterno(mensaje: unknown): string {
  const texto = typeof mensaje === 'string' ? mensaje.trim() : '';
  if (!texto) return MENSAJE_ERROR_INTERNO_GENERICO;

  if (PATRONES_DE_FUGA.some((patron) => patron.test(texto))) {
    return MENSAJE_ERROR_INTERNO_GENERICO;
  }

  return texto.length > LONGITUD_MAXIMA ? `${texto.slice(0, LONGITUD_MAXIMA)}...` : texto;
}