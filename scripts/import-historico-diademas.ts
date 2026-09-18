/**
 * Carga histórica real de diademas (formato de la empresa: hojas "ASIGNACION" y "RETORNO"
 * del archivo "Formato asignacion y retorno"), por sede.
 *
 * A diferencia de ExcelHistoricoActivosService (que asume empleados ya sincronizados),
 * este script CREA los empleados a partir de los datos del propio Excel, porque el
 * histórico real incluye asesores que RRHH todavía no tiene formalmente activos
 * (campañas hispanas con contratación diferida). Esos casos quedan marcados como
 * asignación TEMPORAL; cuando RRHH los active vía sincronización, la asignación
 * ya existente sigue vinculada al mismo empleado (mismo identificacion) sin
 * duplicarse ni perderse.
 *
 * Cada sede tiene su propio archivo Excel y cada uno puede traer las columnas en un
 * orden/cantidad distinta (ej. columnas administrativas de más al inicio). Por eso las
 * columnas NO se leen por posición fija: se resuelven por el nombre del encabezado
 * (fila 1), con normalización de tildes/mayúsculas y un par de fallbacks documentados
 * para los dos encabezados que vienen corruptos en el archivo de la sede 77-1 (placa en
 * ASIGNACION, y día/mes/año en RETORNO). Si falta una columna requerida, el script
 * falla con un error explícito en vez de leer datos desalineados.
 *
 * Todas las actas históricas quedan atribuidas a un usuario "Administrador IT"
 * único (no se recrean cuentas por cada técnico histórico, muchos ya no están en
 * la empresa); el nombre/documento del técnico real se preserva como texto en el
 * historial y en las observaciones de cada asignación/devolución.
 *
 * Estado final de cada diadema: se calcula SIEMPRE a partir de su última asignación
 * (la más reciente por fecha, en toda la BD, no sólo las de este archivo):
 *   - sin fecha de devolución            -> ASIGNADO
 *   - devuelta, columna ESTADO DIADEMA = "CON NOVEDAD" -> DADO_DE_BAJA (dañada, irreversible)
 *   - devuelta, columna ESTADO DIADEMA = "SIN NOVEDAD" -> DISPONIBLE
 *   - devuelta pero con estado ambiguo/no catalogado    -> no se toca, se reporta para revisión manual
 * Un activo que YA esté DADO_DE_BAJA nunca se recalcula (regla de negocio: es irreversible).
 * Esto corrige el bug donde diademas devueltas "CON NOVEDAD" quedaban marcadas DISPONIBLE
 * simplemente porque no tenían una asignación abierta.
 *
 * Lote de carga: todos los activos tocados por una corrida de este script quedan
 * etiquetados con un LoteCarga (número + sede), distinto de LoteCompra (que es de
 * proveedor/factura y no aplica a cargas históricas). Por defecto "Lote 1"; se puede
 * pasar otro número como segundo argumento.
 *
 * Idempotente: se puede volver a correr sin duplicar datos (usa upsert por
 * identificacion/numeroActivo, y verifica existencia de la asignación antes de crearla).
 *
 * Uso: pnpm run import:historico-diademas -- "/ruta/al/archivo.xlsm" [numeroLote=1]
 */
import * as path from 'path';
import { EstadoActivo, EstadoDevolucion, EstadoLaboral, PrismaClient, RolNombre, TipoAsignacion, TipoMovimiento } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import * as XLSX from 'xlsx';
import { normalizarMarcaDiadema } from './lib/normalizar-marca-diadema';

const prisma = new PrismaClient();

const ADMIN_IT_EMAIL = 'administrador.it@aqiassesflow.local';
const ADMIN_IT_NOMBRE = 'Administrador IT';
const CATEGORIA_DIADEMAS = 'Diademas';

// ---------------------------------------------------------------------------
// Resolución de columnas por nombre de encabezado (robusta a orden distinto por sede)
// ---------------------------------------------------------------------------

function normalizarTexto(valor: unknown): string {
  return (valor ?? '')
    .toString()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // quita tildes
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function buscarColumna(header: unknown[], alias: string[]): number {
  const normalizados = header.map(normalizarTexto);
  for (const nombre of alias) {
    const idx = normalizados.indexOf(normalizarTexto(nombre));
    if (idx !== -1) return idx;
  }
  return -1;
}

interface ColumnasAsignacion {
  dia: number; mes: number; anio: number; sede: number; procedimiento: number; tipoDiadema: number;
  documento: number; campana: number; cargo: number; nombre: number; marca: number; serial: number;
  placa: number; precio: number; tipoAsignacion: number; observacion: number;
  tecnicoDocumento: number; tecnicoNombre: number; tecnicoCargo: number; estatusAgente: number;
}

interface ColumnasRetorno {
  dia: number; mes: number; anio: number; sede: number; procedimiento: number; documento: number;
  campana: number; cargo: number; nombre: number; marca: number; serial: number; placa: number;
  estadoDiadema: number; observacion: number; tecnicoDocumento: number; tecnicoNombre: number; tecnicoCargo: number;
}

function resolverColumnasAsignacion(header: unknown[]): ColumnasAsignacion {
  const requerida = (alias: string[], etiqueta: string): number => {
    const idx = buscarColumna(header, alias);
    if (idx === -1) throw new Error(`ASIGNACION: no se encontró la columna "${etiqueta}" (alias probados: ${alias.join(', ')})`);
    return idx;
  };

  const serial = requerida(['SERIAL DIADEMA'], 'SERIAL DIADEMA');
  let placa = buscarColumna(header, ['PLACA DIADEMA']);
  if (placa === -1) {
    // El archivo de la sede 77-1 trae el encabezado de esta columna corrupto (dato en vez de título);
    // en ambos formatos conocidos la placa va inmediatamente después del serial.
    placa = serial + 1;
    console.warn('ASIGNACION: encabezado "PLACA DIADEMA" no encontrado; se usa la columna siguiente a SERIAL DIADEMA como fallback.');
  }

  return {
    dia: requerida(['DIA'], 'DIA'),
    mes: requerida(['MES'], 'MES'),
    anio: requerida(['ANO2'], 'AÑO2'),
    sede: requerida(['SEDE'], 'SEDE'),
    procedimiento: requerida(['PROCEDIMIENTO'], 'PROCEDIMIENTO'),
    tipoDiadema: requerida(['TIPO DE DIADEMA'], 'TIPO DE DIADEMA'),
    documento: requerida(['N DOCUMENTO'], 'N°DOCUMENTO'),
    campana: requerida(['CAMPANA'], 'CAMPAÑA'),
    cargo: requerida(['CARGO'], 'CARGO'),
    nombre: requerida(['NOMBRE COMPLETO'], 'NOMBRE COMPLETO'),
    marca: requerida(['MARCA DIADEMA'], 'MARCA DIADEMA'),
    serial,
    placa,
    precio: requerida(['PRECIO', 'VALOR DIADEMA'], 'PRECIO / VALOR DIADEMA'),
    tipoAsignacion: requerida(['TIPO DE ASIGNACION'], 'TIPO DE ASIGNACION'),
    observacion: requerida(['OBSERVACION'], 'OBSERVACIÓN.'),
    tecnicoDocumento: requerida(['N DOC TECNICO QUE ASIGNADA'], 'N° DOC. TECNICO QUE ASIGNADA'),
    tecnicoNombre: requerida(['NOMBRE TECNICO'], 'NOMBRE TECNICO'),
    tecnicoCargo: requerida(['CARGO TECNICO'], 'CARGO TECNICO'),
    estatusAgente: requerida(['ESTATUS AGENTE'], 'ESTATUS AGENTE'),
  };
}

function resolverColumnasRetorno(header: unknown[]): ColumnasRetorno {
  const requerida = (alias: string[], etiqueta: string): number => {
    const idx = buscarColumna(header, alias);
    if (idx === -1) throw new Error(`RETORNO: no se encontró la columna "${etiqueta}" (alias probados: ${alias.join(', ')})`);
    return idx;
  };

  const sede = requerida(['SEDE'], 'SEDE');
  let dia = buscarColumna(header, ['DIA']);
  let mes = buscarColumna(header, ['MES']);
  let anio = buscarColumna(header, ['ANO2']);
  if (dia === -1 || mes === -1 || anio === -1) {
    // El archivo de la sede 77-1 trae estos 3 encabezados corruptos; en ambos formatos
    // conocidos van inmediatamente antes de SEDE, en el mismo orden.
    dia = sede - 3;
    mes = sede - 2;
    anio = sede - 1;
    console.warn('RETORNO: encabezados DIA/MES/AÑO2 no encontrados; se usa la posición relativa a SEDE como fallback.');
  }

  return {
    dia, mes, anio, sede,
    procedimiento: requerida(['PROCEDIMIENTO'], 'PROCEDIMIENTO'),
    documento: requerida(['N DOCUMENTO'], 'N°DOCUMENTO'),
    campana: requerida(['CAMPANA'], 'CAMPAÑA'),
    cargo: requerida(['CARGO'], 'CARGO'),
    nombre: requerida(['NOMBRE COMPLETO'], 'NOMBRE COMPLETO'),
    marca: requerida(['MARCA DIADEMA'], 'MARCA DIADEMA'),
    serial: requerida(['SERIAL DIADEMA'], 'SERIAL DIADEMA'),
    placa: requerida(['PLACA DIADEMA'], 'PLACA DIADEMA'),
    estadoDiadema: requerida(['ESTADO DIADEMA'], 'ESTADO DIADEMA'),
    observacion: requerida(['OBSERVACION'], 'OBSERVACIÓN.'),
    tecnicoDocumento: requerida(['N DOC TECNICO QUE RECIBE'], 'N° DOC. TECNICO QUE RECIBE'),
    tecnicoNombre: requerida(['NOMBRE TECNICO'], 'NOMBRE TECNICO'),
    tecnicoCargo: requerida(['CARGO TECNICO'], 'CARGO TECNICO'),
  };
}

// ---------------------------------------------------------------------------
// Parseo de valores
// ---------------------------------------------------------------------------

interface FilaAsignacion {
  fecha: Date;
  sede: string;
  procedimiento: string;
  tipoDiadema: string;
  documento: string;
  campana: string | null;
  cargo: string | null;
  nombre: string;
  marca: string;
  serial: string | null;
  numeroActivo: string;
  precio: number | null;
  tipoAsignacion: TipoAsignacion;
  observacion: string | null;
  tecnicoDocumento: string | null;
  tecnicoNombre: string | null;
  tecnicoCargo: string | null;
  estatusAgente: EstadoLaboral;
}

interface FilaRetorno {
  fecha: Date;
  sede: string;
  procedimiento: string;
  documento: string;
  nombre: string;
  numeroActivo: string;
  estadoDiadema: string | null;
  observacion: string | null;
  tecnicoDocumento: string | null;
  tecnicoNombre: string | null;
  tecnicoCargo: string | null;
}

function limpiar(valor: unknown): string {
  return (valor ?? '').toString().trim();
}

function limpiarONull(valor: unknown): string | null {
  const v = limpiar(valor);
  if (!v || v.toUpperCase() === 'N/A') return null;
  return v;
}

function normalizarPlaca(valor: unknown): string | null {
  const v = limpiar(valor).replace(/[´'`]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!v || v.toUpperCase() === 'N/A') return null;
  return v;
}

function normalizarSede(valor: unknown): string {
  return limpiar(valor).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parsePrecio(valor: unknown): number | null {
  const digitos = limpiar(valor).replace(/[^\d]/g, '');
  if (!digitos) return null;
  return parseInt(digitos, 10);
}

function parseTipoAsignacion(valor: unknown): TipoAsignacion {
  return limpiar(valor).toUpperCase().includes('TEMPORAL') ? TipoAsignacion.TEMPORAL : TipoAsignacion.PERMANENTE;
}

function parseEstatusAgente(valor: unknown): EstadoLaboral {
  return limpiar(valor).toUpperCase() === 'RETIRADO' ? EstadoLaboral.INACTIVO : EstadoLaboral.ACTIVO;
}

function mapEstadoDevolucion(valor: string | null): EstadoDevolucion | null {
  if (!valor) return null;
  const v = valor.toUpperCase().trim();
  if (v === 'SIN NOVEDAD') return EstadoDevolucion.SIN_NOVEDAD;
  if (v === 'CON NOVEDAD') return EstadoDevolucion.CON_NOVEDAD;
  return null; // texto libre no catalogado (ej. "microfono con ruido"): no se autoclasifica
}

function construirFecha(dia: unknown, mes: unknown, anio: unknown): Date | null {
  const d = parseInt(limpiar(dia), 10);
  const m = parseInt(limpiar(mes), 10);
  const y = parseInt(limpiar(anio), 10);
  if (!d || !m || !y) return null;
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function notaTecnico(nombre: string | null, documento: string | null, cargo: string | null): string | null {
  if (!nombre && !documento) return null;
  const partes = [nombre, documento ? `CC ${documento}` : null, cargo].filter(Boolean);
  return `Técnico histórico: ${partes.join(' - ')}`;
}

function combinarObservaciones(...partes: (string | null | undefined)[]): string | null {
  const limpio = partes.map((p) => (p ? p.trim() : '')).filter(Boolean);
  return limpio.length ? limpio.join(' | ') : null;
}

// ---------------------------------------------------------------------------
// Lectura de hojas
// ---------------------------------------------------------------------------

async function leerAsignaciones(ws: XLSX.WorkSheet): Promise<FilaAsignacion[]> {
  const filas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
  const cols = resolverColumnasAsignacion(filas[0]);
  const resultado: FilaAsignacion[] = [];
  let omitidas = 0;
  let vaciasSeguidas = 0;

  for (let i = 1; i < filas.length; i++) {
    const fila = filas[i];
    const documento = limpiar(fila[cols.documento]);
    const numeroActivo = normalizarPlaca(fila[cols.placa]);
    const nombre = limpiar(fila[cols.nombre]);
    const fecha = construirFecha(fila[cols.dia], fila[cols.mes], fila[cols.anio]);

    if (!documento && !numeroActivo && !nombre && !fecha) {
      vaciasSeguidas++;
      if (resultado.length > 0 && vaciasSeguidas > 500) break; // cola de celdas vacías/formato del Excel
      continue;
    }
    vaciasSeguidas = 0;

    if (!documento || !numeroActivo || !nombre || !fecha) {
      omitidas++;
      continue;
    }

    resultado.push({
      fecha,
      sede: limpiar(fila[cols.sede]),
      procedimiento: limpiar(fila[cols.procedimiento]),
      tipoDiadema: limpiar(fila[cols.tipoDiadema]),
      documento,
      campana: limpiarONull(fila[cols.campana]),
      cargo: limpiarONull(fila[cols.cargo]),
      nombre,
      marca: limpiar(fila[cols.marca]) || 'No especificada',
      serial: limpiarONull(fila[cols.serial]),
      numeroActivo,
      precio: parsePrecio(fila[cols.precio]),
      tipoAsignacion: parseTipoAsignacion(fila[cols.tipoAsignacion]),
      observacion: limpiarONull(fila[cols.observacion]),
      tecnicoDocumento: limpiarONull(fila[cols.tecnicoDocumento]),
      tecnicoNombre: limpiarONull(fila[cols.tecnicoNombre]),
      tecnicoCargo: limpiarONull(fila[cols.tecnicoCargo]),
      estatusAgente: parseEstatusAgente(fila[cols.estatusAgente]),
    });
  }

  resultado.sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
  console.log(`ASIGNACION: ${resultado.length} filas válidas, ${omitidas} omitidas (faltan datos clave).`);
  return resultado;
}

async function leerRetornos(ws: XLSX.WorkSheet): Promise<FilaRetorno[]> {
  const filas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
  const cols = resolverColumnasRetorno(filas[0]);
  const resultado: FilaRetorno[] = [];
  let omitidas = 0;
  let vaciasSeguidas = 0;

  for (let i = 1; i < filas.length; i++) {
    const fila = filas[i];
    const documento = limpiar(fila[cols.documento]);
    const numeroActivo = normalizarPlaca(fila[cols.placa]);
    const fecha = construirFecha(fila[cols.dia], fila[cols.mes], fila[cols.anio]);

    if (!documento && !numeroActivo && !fecha) {
      vaciasSeguidas++;
      if (resultado.length > 0 && vaciasSeguidas > 500) break;
      continue;
    }
    vaciasSeguidas = 0;

    if (!documento || !numeroActivo || !fecha) {
      omitidas++;
      continue;
    }

    resultado.push({
      fecha,
      sede: limpiar(fila[cols.sede]),
      procedimiento: limpiar(fila[cols.procedimiento]),
      documento,
      nombre: limpiar(fila[cols.nombre]),
      numeroActivo,
      estadoDiadema: limpiarONull(fila[cols.estadoDiadema]),
      observacion: limpiarONull(fila[cols.observacion]),
      tecnicoDocumento: limpiarONull(fila[cols.tecnicoDocumento]),
      tecnicoNombre: limpiarONull(fila[cols.tecnicoNombre]),
      tecnicoCargo: limpiarONull(fila[cols.tecnicoCargo]),
    });
  }

  resultado.sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
  console.log(`RETORNO: ${resultado.length} filas válidas, ${omitidas} omitidas (faltan datos clave).`);
  return resultado;
}

// ---------------------------------------------------------------------------
// Backfill de estadoDevolucion para asignaciones ya importadas antes de que
// existiera esta columna (se infiere del texto "Estado: X" en observacionesDevolucion).
// ---------------------------------------------------------------------------

async function backfillEstadoDevolucion(): Promise<void> {
  const pendientes = await prisma.asignacion.findMany({
    where: { estadoDevolucion: null, observacionesDevolucion: { not: null } },
    select: { id: true, observacionesDevolucion: true },
  });
  let actualizadas = 0;
  for (const a of pendientes) {
    const m = a.observacionesDevolucion!.match(/Estado:\s*([^|]+)/);
    if (!m) continue;
    const estado = mapEstadoDevolucion(m[1]);
    if (!estado) continue;
    await prisma.asignacion.update({ where: { id: a.id }, data: { estadoDevolucion: estado } });
    actualizadas++;
  }
  if (actualizadas > 0) {
    console.log(`Backfill estadoDevolucion: ${actualizadas} asignaciones existentes actualizadas desde su texto histórico.`);
  }
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

async function main() {
  const filePath = process.argv[2];
  const numeroLote = parseInt(process.argv[3] ?? '1', 10) || 1;
  if (!filePath) {
    console.error('Uso: pnpm run import:historico-diademas -- "/ruta/al/archivo.xlsm" [numeroLote=1]');
    process.exit(1);
  }

  console.log(`Leyendo ${filePath} (Lote ${numeroLote}) ...`);
  const wb = XLSX.readFile(filePath, { cellDates: true });
  const hojaAsignacion = wb.Sheets['ASIGNACION'];
  const hojaRetorno = wb.Sheets['RETORNO'];
  if (!hojaAsignacion) throw new Error('No se encontró la hoja "ASIGNACION"');
  if (!hojaRetorno) throw new Error('No se encontró la hoja "RETORNO"');

  await backfillEstadoDevolucion();

  const asignaciones = await leerAsignaciones(hojaAsignacion);
  const retornos = await leerRetornos(hojaRetorno);

  // ---- Catálogos base ----
  const categoria = await prisma.categoriaActivo.upsert({
    where: { nombreCategoria: CATEGORIA_DIADEMAS },
    update: {},
    create: { nombreCategoria: CATEGORIA_DIADEMAS },
  });
  const estadoDisponible = await prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });
  const estadoAsignado = await prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.ASIGNADO } });
  const estadoDadoBaja = await prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DADO_DE_BAJA } });

  const rolAdminActivos = await prisma.rol.findUniqueOrThrow({ where: { nombre: RolNombre.ADMIN_ACTIVOS_TI } });
  const adminIT = await prisma.usuarioSistema.upsert({
    where: { email: ADMIN_IT_EMAIL },
    update: {},
    create: {
      email: ADMIN_IT_EMAIL,
      nombre: ADMIN_IT_NOMBRE,
      passwordHash: await bcrypt.hash(randomBytes(24).toString('hex'), 12),
      idRol: rolAdminActivos.id,
    },
  });
  console.log(`Usuario "${ADMIN_IT_NOMBRE}" listo (id ${adminIT.id}). Actualiza su email/nombre luego vía PATCH /usuarios/${adminIT.id} si quieres.`);

  const areaCache = new Map<string, number>();
  const empleadoCache = new Map<string, number>();
  const activoCache = new Map<string, { id: number; idEstado: number }>();
  const loteCache = new Map<string, number>();
  const tipoActivoCache = new Map<string, number>();

  async function getOCrearTipoActivo(marcaCruda: string): Promise<number> {
    const identificadorPadre = normalizarMarcaDiadema(marcaCruda);
    const cacheado = tipoActivoCache.get(identificadorPadre);
    if (cacheado) return cacheado;

    const tipoActivo = await prisma.tipoActivo.upsert({
      where: { idCategoriaActivo_identificadorPadre: { idCategoriaActivo: categoria.id, identificadorPadre } },
      update: {},
      create: {
        idCategoriaActivo: categoria.id,
        identificadorPadre,
        marca: identificadorPadre === 'SIN_ESPECIFICAR' ? 'SIN ESPECIFICAR' : marcaCruda.trim().toUpperCase(),
      },
    });
    tipoActivoCache.set(identificadorPadre, tipoActivo.id);
    return tipoActivo.id;
  }

  async function getOCrearArea(nombre: string | null): Promise<number | null> {
    if (!nombre) return null;
    const key = nombre.toUpperCase();
    if (areaCache.has(key)) return areaCache.get(key)!;
    let area = await prisma.area.findFirst({ where: { nombre: key } });
    if (!area) area = await prisma.area.create({ data: { nombre: key } });
    areaCache.set(key, area.id);
    return area.id;
  }

  async function getOCrearLote(sedeOriginal: string): Promise<number | null> {
    const sede = normalizarSede(sedeOriginal);
    if (!sede) return null;
    const key = `${numeroLote}|${sede}`;
    if (loteCache.has(key)) return loteCache.get(key)!;
    const lote = await prisma.loteCarga.upsert({
      where: { numero_sede: { numero: numeroLote, sede } },
      update: {},
      create: { numero: numeroLote, sede, archivoOrigen: path.basename(filePath) },
    });
    loteCache.set(key, lote.id);
    return lote.id;
  }

  async function upsertEmpleado(fila: FilaAsignacion): Promise<number> {
    const idArea = await getOCrearArea(fila.campana);
    const existente = await prisma.empleado.findUnique({ where: { identificacion: fila.documento } });

    // El cubo de RRHH (ExcelEmpleadosService) es la fuente autoritativa de estado laboral una
    // vez que ya sincronizó a este empleado; la columna "ESTATUS AGENTE" de este Excel histórico
    // es más vieja/menos confiable y no debe pisarla en una reimportación.
    const cuboYaTieneAutoridad = existente?.ultimaSincronizacion != null;

    const data = {
      nombre: fila.nombre,
      idArea: idArea ?? undefined,
      cargo: fila.cargo ?? undefined,
      ...(cuboYaTieneAutoridad
        ? {}
        : {
            estadoLaboral: fila.estatusAgente,
            fechaDesactivacion: fila.estatusAgente === EstadoLaboral.INACTIVO ? fila.fecha : null,
          }),
    };
    const empleado = await prisma.empleado.upsert({
      where: { identificacion: fila.documento },
      update: data,
      create: {
        identificacion: fila.documento,
        nombre: fila.nombre,
        idArea: idArea ?? undefined,
        cargo: fila.cargo ?? undefined,
        estadoLaboral: fila.estatusAgente,
        fechaDesactivacion: fila.estatusAgente === EstadoLaboral.INACTIVO ? fila.fecha : null,
      },
    });
    empleadoCache.set(fila.documento, empleado.id);
    return empleado.id;
  }

  async function getOCrearActivo(fila: FilaAsignacion): Promise<{ id: number; idEstado: number }> {
    const cacheado = activoCache.get(fila.numeroActivo);
    if (cacheado) return cacheado;

    let activo = await prisma.activo.findUnique({ where: { numeroActivo: fila.numeroActivo } });
    const idLoteCarga = await getOCrearLote(fila.sede);
    if (!activo) {
      let serial = fila.serial;
      if (serial) {
        const otroConMismoSerial = await prisma.activo.findUnique({ where: { serial } });
        if (otroConMismoSerial) {
          console.warn(
            `Placa ${fila.numeroActivo}: serial "${serial}" ya usado por otro activo (id ${otroConMismoSerial.id}); se omite el serial (dato repetido en el Excel).`,
          );
          serial = null;
        }
      }
      const idTipoActivo = await getOCrearTipoActivo(fila.marca);
      activo = await prisma.activo.create({
        data: {
          numeroActivo: fila.numeroActivo,
          idCategoriaActivo: categoria.id,
          idLoteCarga: idLoteCarga ?? undefined,
          idTipoActivo,
          serial: serial ?? undefined,
          fechaIngreso: fila.fecha,
          valorActivo: fila.precio ?? undefined,
          idEstado: estadoDisponible.id,
        },
      });
      await prisma.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: adminIT.id,
          accion: 'INGRESO',
          detalles: { origen: 'carga_historica_diademas_excel', lote: numeroLote, sede: normalizarSede(fila.sede) },
        },
      });
    }
    const entrada = { id: activo.id, idEstado: activo.idEstado };
    activoCache.set(fila.numeroActivo, entrada);
    return entrada;
  }

  let asignacionesCreadas = 0;
  let asignacionesExistentes = 0;
  let devolucionesAplicadas = 0;

  for (const fila of asignaciones) {
    try {
      const idEmpleado = await upsertEmpleado(fila);
      const activo = await getOCrearActivo(fila);

      const existente = await prisma.asignacion.findFirst({
        where: {
          idActivo: activo.id,
          idEmpleado,
          fechaAsignacion: fila.fecha,
          origenHistorico: true,
        },
      });
      if (existente) {
        asignacionesExistentes++;
        continue;
      }

      const observacionesEntrega = combinarObservaciones(
        fila.observacion,
        `Sede: ${fila.sede}`,
        `Procedimiento: ${fila.procedimiento}`,
        notaTecnico(fila.tecnicoNombre, fila.tecnicoDocumento, fila.tecnicoCargo),
      );

      const asignacion = await prisma.asignacion.create({
        data: {
          idActivo: activo.id,
          idEmpleado,
          fechaAsignacion: fila.fecha,
          observacionesEntrega,
          origenHistorico: true,
          tipoAsignacion: fila.tipoAsignacion,
        },
      });
      asignacionesCreadas++;

      await prisma.acta.create({
        data: {
          idAsignacion: asignacion.id,
          tipoMovimiento: TipoMovimiento.ASIGNACION,
          generadoPorUsuario: adminIT.id,
          fechaGeneracion: fila.fecha,
        },
      });

      await prisma.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: adminIT.id,
          accion: 'ASIGNACION_HISTORICA',
          fechaAccion: fila.fecha,
          detalles: {
            idAsignacion: asignacion.id,
            idEmpleado,
            tipoDiadema: fila.tipoDiadema,
            tipoAsignacion: fila.tipoAsignacion,
            tecnicoReal: { nombre: fila.tecnicoNombre, documento: fila.tecnicoDocumento, cargo: fila.tecnicoCargo },
          },
        },
      });
    } catch (err) {
      console.error(`Error procesando asignación (doc ${fila.documento}, placa ${fila.numeroActivo}):`, err);
    }
  }

  console.log(`Asignaciones: ${asignacionesCreadas} creadas, ${asignacionesExistentes} ya existían (rerun idempotente).`);

  // ---- Aplicar cada retorno a SU asignación abierta: misma placa Y mismo empleado que la
  // devuelve. Emparejar solo por placa (ignorando quién la devuelve) es el bug que hacía que
  // un RETIRO de una persona cerrara por error la asignación de otra persona distinta que
  // recibió la misma placa el mismo día (ej. placa 1528-38059: la devuelve un empleado, y
  // ese mismo día se reasigna a otro empleado distinto; el retorno debe seguir a QUIEN la
  // devolvió, no "a la siguiente asignación abierta que encuentre" para esa placa). ----
  let retornosSinAsignacion = 0;

  for (const retorno of retornos) {
    const activo = await prisma.activo.findUnique({ where: { numeroActivo: retorno.numeroActivo } });
    if (!activo) {
      console.warn(`RETORNO ignorado: no existe ningún activo con placa ${retorno.numeroActivo}`);
      continue;
    }

    const empleadoQueDevuelve = await prisma.empleado.findUnique({ where: { identificacion: retorno.documento } });
    if (!empleadoQueDevuelve) {
      console.warn(
        `RETORNO ignorado: no existe ningún empleado con documento ${retorno.documento} (placa ${retorno.numeroActivo}, ${retorno.nombre}).`,
      );
      retornosSinAsignacion++;
      continue;
    }

    const asignacion = await prisma.asignacion.findFirst({
      where: {
        idActivo: activo.id,
        idEmpleado: empleadoQueDevuelve.id,
        origenHistorico: true,
        fechaDevolucion: null,
      },
      orderBy: [{ fechaAsignacion: 'asc' }, { id: 'asc' }],
    });

    if (!asignacion) {
      // No es un error de datos: normalmente pasa porque la asignación original de este
      // empleado viene de una sede/archivo que aún no se ha cargado. No se le quita el activo
      // a ningún otro empleado para "cuadrar" este retorno.
      console.warn(
        `RETORNO ${retorno.numeroActivo}: no hay asignación abierta de ${retorno.nombre} (doc ${retorno.documento}) para esa placa; no se aplica (posible asignación de otra sede/carga aún no importada).`,
      );
      retornosSinAsignacion++;
      continue;
    }

    {
      const observacionesDevolucion = combinarObservaciones(
        retorno.estadoDiadema ? `Estado: ${retorno.estadoDiadema}` : null,
        retorno.observacion,
        `Sede: ${retorno.sede}`,
        notaTecnico(retorno.tecnicoNombre, retorno.tecnicoDocumento, retorno.tecnicoCargo),
      );

      await prisma.asignacion.update({
        where: { id: asignacion.id },
        data: {
          fechaDevolucion: retorno.fecha,
          observacionesDevolucion,
          estadoDevolucion: mapEstadoDevolucion(retorno.estadoDiadema),
        },
      });

      await prisma.acta.create({
        data: {
          idAsignacion: asignacion.id,
          tipoMovimiento: TipoMovimiento.DEVOLUCION,
          generadoPorUsuario: adminIT.id,
          fechaGeneracion: retorno.fecha,
        },
      });

      await prisma.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: adminIT.id,
          accion: 'DEVOLUCION_HISTORICA',
          fechaAccion: retorno.fecha,
          detalles: {
            idAsignacion: asignacion.id,
            estadoDiadema: retorno.estadoDiadema,
            tecnicoReal: { nombre: retorno.tecnicoNombre, documento: retorno.tecnicoDocumento, cargo: retorno.tecnicoCargo },
          },
        },
      });
      devolucionesAplicadas++;
    }
  }

  console.log(`Devoluciones aplicadas: ${devolucionesAplicadas}. Retornos sin asignación abierta correspondiente: ${retornosSinAsignacion}.`);

  // ---- Estado final: se recalcula para TODAS las diademas (no sólo las tocadas en esta
  // corrida), a partir de su última asignación real en BD. Así esta corrida también corrige
  // datos importados antes de que existiera la columna estadoDevolucion. ----
  const { actualizados, revisionManual } = await recalcularEstados(categoria.id, estadoDisponible.id, estadoAsignado.id, estadoDadoBaja.id);
  console.log(`Estado final actualizado en ${actualizados} activos.`);
  if (revisionManual.length) {
    console.warn(
      `⚠ ${revisionManual.length} activos con estado de devolución ambiguo/no catalogado (no se autoclasificaron, requieren revisión manual): ${revisionManual.join(', ')}`,
    );
  }

  await validarResultados(categoria.id, estadoDisponible.id, estadoAsignado.id, estadoDadoBaja.id);

  console.log('Importación completada.');
}

// ---------------------------------------------------------------------------
// Recalcular estado final de cada diadema a partir de su última asignación real
// ---------------------------------------------------------------------------

async function recalcularEstados(
  idCategoria: number,
  idEstadoDisponible: number,
  idEstadoAsignado: number,
  idEstadoDadoBaja: number,
): Promise<{ actualizados: number; revisionManual: string[] }> {
  const activos = await prisma.activo.findMany({
    where: { idCategoriaActivo: idCategoria },
    select: { id: true, numeroActivo: true, idEstado: true },
  });

  let actualizados = 0;
  const revisionManual: string[] = [];

  for (const a of activos) {
    if (a.idEstado === idEstadoDadoBaja) continue; // irreversible, nunca se recalcula

    // Desempate para movimientos del mismo día: cuando dos asignaciones caen en la misma
    // fecha, "id" desc respeta el orden real en que se procesaron/insertaron (que a su vez
    // sigue el orden cronológico de las filas del Excel), en vez de un orden no determinístico.
    const ultima = await prisma.asignacion.findFirst({
      where: { idActivo: a.id },
      orderBy: [{ fechaAsignacion: 'desc' }, { id: 'desc' }],
    });

    let idEstadoCorrecto: number | null;
    if (!ultima) {
      idEstadoCorrecto = idEstadoDisponible; // nunca ha sido asignada
    } else if (!ultima.fechaDevolucion) {
      idEstadoCorrecto = idEstadoAsignado;
    } else if (ultima.estadoDevolucion === EstadoDevolucion.CON_NOVEDAD) {
      idEstadoCorrecto = idEstadoDadoBaja;
    } else if (ultima.estadoDevolucion === EstadoDevolucion.SIN_NOVEDAD) {
      idEstadoCorrecto = idEstadoDisponible;
    } else {
      idEstadoCorrecto = null; // ambiguo: no se toca
      revisionManual.push(a.numeroActivo);
    }

    if (idEstadoCorrecto !== null && idEstadoCorrecto !== a.idEstado) {
      await prisma.activo.update({ where: { id: a.id }, data: { idEstado: idEstadoCorrecto } });
      actualizados++;
    }
  }

  return { actualizados, revisionManual };
}

// ---------------------------------------------------------------------------
// Validación: recalcula en modo lectura y compara contra lo guardado, reporta
// conteos por estado/lote/sede y la "ubicación" de cada diadema (empleado que la
// tiene, o bodega de alistamiento si está disponible).
// ---------------------------------------------------------------------------

async function validarResultados(
  idCategoria: number,
  idEstadoDisponible: number,
  idEstadoAsignado: number,
  idEstadoDadoBaja: number,
): Promise<void> {
  const activos = await prisma.activo.findMany({
    where: { idCategoriaActivo: idCategoria },
    include: { estado: true, loteCarga: true },
  });

  const conteoPorEstado = new Map<string, number>();
  const conteoPorLoteSede = new Map<string, number>();
  const inconsistencias: string[] = [];
  let enBodegaAlistamiento = 0;
  let conUsuario = 0;

  for (const a of activos) {
    conteoPorEstado.set(a.estado.nombreEstado, (conteoPorEstado.get(a.estado.nombreEstado) ?? 0) + 1);

    const claveLote = a.loteCarga ? `Lote ${a.loteCarga.numero} / Sede ${a.loteCarga.sede}` : 'Sin lote';
    conteoPorLoteSede.set(claveLote, (conteoPorLoteSede.get(claveLote) ?? 0) + 1);

    const ultima = await prisma.asignacion.findFirst({ where: { idActivo: a.id }, orderBy: { fechaAsignacion: 'desc' } });
    if (ultima && !ultima.fechaDevolucion) {
      conUsuario++;
    } else {
      enBodegaAlistamiento++;
    }

    // Invariante: nada DISPONIBLE puede tener su último retorno CON_NOVEDAD.
    if (a.idEstado === idEstadoDisponible && ultima?.estadoDevolucion === EstadoDevolucion.CON_NOVEDAD) {
      inconsistencias.push(a.numeroActivo);
    }
  }

  console.log('\n===== VALIDACIÓN DE RESULTADOS =====');
  console.log('Total diademas:', activos.length);
  console.log('Por estado:', Object.fromEntries(conteoPorEstado));
  console.log('Por lote/sede:', Object.fromEntries(conteoPorLoteSede));
  console.log(`Ubicación: ${conUsuario} con un usuario asignado, ${enBodegaAlistamiento} en BODEGA ALISTAMIENTO.`);

  if (inconsistencias.length) {
    console.error(
      `✗ INCONSISTENCIA: ${inconsistencias.length} activos DISPONIBLE cuyo último retorno fue "CON NOVEDAD": ${inconsistencias.join(', ')}`,
    );
  } else {
    console.log('✓ Ninguna diadema DISPONIBLE tiene su último retorno en "CON NOVEDAD".');
  }
  console.log('=====================================\n');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
