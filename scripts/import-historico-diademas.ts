/**
 * Carga histórica real de diademas (formato de la empresa: hojas "ASIGNACION" y "RETORNO"
 * del archivo "Formato asignacion y retorno").
 *
 * A diferencia de ExcelHistoricoActivosService (que asume empleados ya sincronizados),
 * este script CREA los empleados a partir de los datos del propio Excel, porque el
 * histórico real incluye asesores que RRHH todavía no tiene formalmente activos
 * (campañas hispanas con contratación diferida). Esos casos quedan marcados como
 * asignación TEMPORAL; cuando RRHH los active vía sincronización, la asignación
 * ya existente sigue vinculada al mismo empleado (mismo identificacion) sin
 * duplicarse ni perderse.
 *
 * Todas las actas históricas quedan atribuidas a un usuario "Administrador IT"
 * único (no se recrean cuentas por cada técnico histórico, muchos ya no están en
 * la empresa); el nombre/documento del técnico real se preserva como texto en el
 * historial y en las observaciones de cada asignación/devolución.
 *
 * Idempotente: se puede volver a correr sin duplicar datos (usa upsert por
 * identificacion/numeroActivo, y verifica existencia de la asignación antes de crearla).
 *
 * Uso: pnpm run import:historico-diademas -- "/ruta/al/archivo.xlsm"
 */
import { EstadoActivo, EstadoLaboral, PrismaClient, RolNombre, TipoAsignacion, TipoMovimiento } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import * as XLSX from 'xlsx';

const prisma = new PrismaClient();

const ADMIN_IT_EMAIL = 'administrador.it@aqiassesflow.local';
const ADMIN_IT_NOMBRE = 'Administrador IT';
const CATEGORIA_DIADEMAS = 'Diademas';

const COL_ASIG = {
  dia: 4,
  mes: 5,
  anio: 6,
  sede: 7,
  procedimiento: 8,
  tipoDiadema: 9,
  documento: 13,
  campana: 14,
  cargo: 15,
  nombre: 16,
  marca: 17,
  serial: 18,
  placa: 19,
  precio: 20,
  tipoAsignacion: 21,
  observacion: 22,
  tecnicoDocumento: 24,
  tecnicoNombre: 25,
  tecnicoCargo: 26,
  estatusAgente: 27,
};

const COL_RET = {
  dia: 2,
  mes: 3,
  anio: 4,
  sede: 5,
  procedimiento: 6,
  documento: 11,
  campana: 12,
  cargo: 13,
  nombre: 14,
  marca: 15,
  serial: 16,
  placa: 17,
  estadoDiadema: 18,
  observacion: 19,
  tecnicoDocumento: 21,
  tecnicoNombre: 22,
  tecnicoCargo: 23,
};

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

async function leerAsignaciones(ws: XLSX.WorkSheet): Promise<FilaAsignacion[]> {
  const filas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
  const resultado: FilaAsignacion[] = [];
  let omitidas = 0;

  for (let i = 1; i < filas.length; i++) {
    const fila = filas[i];
    const documento = limpiar(fila[COL_ASIG.documento]);
    const numeroActivo = normalizarPlaca(fila[COL_ASIG.placa]);
    const nombre = limpiar(fila[COL_ASIG.nombre]);
    const fecha = construirFecha(fila[COL_ASIG.dia], fila[COL_ASIG.mes], fila[COL_ASIG.anio]);

    if (!documento || !numeroActivo || !nombre || !fecha) {
      omitidas++;
      continue;
    }

    resultado.push({
      fecha,
      sede: limpiar(fila[COL_ASIG.sede]),
      procedimiento: limpiar(fila[COL_ASIG.procedimiento]),
      tipoDiadema: limpiar(fila[COL_ASIG.tipoDiadema]),
      documento,
      campana: limpiarONull(fila[COL_ASIG.campana]),
      cargo: limpiarONull(fila[COL_ASIG.cargo]),
      nombre,
      marca: limpiar(fila[COL_ASIG.marca]) || 'No especificada',
      serial: limpiarONull(fila[COL_ASIG.serial]),
      numeroActivo,
      precio: parsePrecio(fila[COL_ASIG.precio]),
      tipoAsignacion: parseTipoAsignacion(fila[COL_ASIG.tipoAsignacion]),
      observacion: limpiarONull(fila[COL_ASIG.observacion]),
      tecnicoDocumento: limpiarONull(fila[COL_ASIG.tecnicoDocumento]),
      tecnicoNombre: limpiarONull(fila[COL_ASIG.tecnicoNombre]),
      tecnicoCargo: limpiarONull(fila[COL_ASIG.tecnicoCargo]),
      estatusAgente: parseEstatusAgente(fila[COL_ASIG.estatusAgente]),
    });
  }

  resultado.sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
  console.log(`ASIGNACION: ${resultado.length} filas válidas, ${omitidas} omitidas (faltan datos clave).`);
  return resultado;
}

async function leerRetornos(ws: XLSX.WorkSheet): Promise<FilaRetorno[]> {
  const filas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
  const resultado: FilaRetorno[] = [];
  let omitidas = 0;

  for (let i = 1; i < filas.length; i++) {
    const fila = filas[i];
    const documento = limpiar(fila[COL_RET.documento]);
    const numeroActivo = normalizarPlaca(fila[COL_RET.placa]);
    const fecha = construirFecha(fila[COL_RET.dia], fila[COL_RET.mes], fila[COL_RET.anio]);

    if (!documento || !numeroActivo || !fecha) {
      omitidas++;
      continue;
    }

    resultado.push({
      fecha,
      sede: limpiar(fila[COL_RET.sede]),
      procedimiento: limpiar(fila[COL_RET.procedimiento]),
      documento,
      nombre: limpiar(fila[COL_RET.nombre]),
      numeroActivo,
      estadoDiadema: limpiarONull(fila[COL_RET.estadoDiadema]),
      observacion: limpiarONull(fila[COL_RET.observacion]),
      tecnicoDocumento: limpiarONull(fila[COL_RET.tecnicoDocumento]),
      tecnicoNombre: limpiarONull(fila[COL_RET.tecnicoNombre]),
      tecnicoCargo: limpiarONull(fila[COL_RET.tecnicoCargo]),
    });
  }

  resultado.sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
  console.log(`RETORNO: ${resultado.length} filas válidas, ${omitidas} omitidas (faltan datos clave).`);
  return resultado;
}

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Uso: pnpm run import:historico-diademas -- "/ruta/al/archivo.xlsm"');
    process.exit(1);
  }

  console.log(`Leyendo ${filePath} ...`);
  const wb = XLSX.readFile(filePath, { cellDates: true });
  const hojaAsignacion = wb.Sheets['ASIGNACION'];
  const hojaRetorno = wb.Sheets['RETORNO'];
  if (!hojaAsignacion) throw new Error('No se encontró la hoja "ASIGNACION"');
  if (!hojaRetorno) throw new Error('No se encontró la hoja "RETORNO"');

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

  async function getOCrearArea(nombre: string | null): Promise<number | null> {
    if (!nombre) return null;
    const key = nombre.toUpperCase();
    if (areaCache.has(key)) return areaCache.get(key)!;
    let area = await prisma.area.findFirst({ where: { nombre: key } });
    if (!area) area = await prisma.area.create({ data: { nombre: key } });
    areaCache.set(key, area.id);
    return area.id;
  }

  async function upsertEmpleado(fila: FilaAsignacion): Promise<number> {
    const idArea = await getOCrearArea(fila.campana);
    const data = {
      nombre: fila.nombre,
      idArea: idArea ?? undefined,
      cargo: fila.cargo ?? undefined,
      estadoLaboral: fila.estatusAgente,
      fechaDesactivacion: fila.estatusAgente === EstadoLaboral.INACTIVO ? fila.fecha : null,
    };
    const empleado = await prisma.empleado.upsert({
      where: { identificacion: fila.documento },
      update: data,
      create: { identificacion: fila.documento, ...data },
    });
    empleadoCache.set(fila.documento, empleado.id);
    return empleado.id;
  }

  async function getOCrearActivo(fila: FilaAsignacion): Promise<{ id: number; idEstado: number }> {
    const cacheado = activoCache.get(fila.numeroActivo);
    if (cacheado) return cacheado;

    let activo = await prisma.activo.findUnique({ where: { numeroActivo: fila.numeroActivo } });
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
      activo = await prisma.activo.create({
        data: {
          numeroActivo: fila.numeroActivo,
          idCategoriaActivo: categoria.id,
          marca: fila.marca,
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
          detalles: { origen: 'carga_historica_diademas_excel' },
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

  // ---- Emparejar retornos con sus asignaciones, por número de activo, en orden cronológico ----
  const retornosPorActivo = new Map<string, FilaRetorno[]>();
  for (const r of retornos) {
    const lista = retornosPorActivo.get(r.numeroActivo) ?? [];
    lista.push(r);
    retornosPorActivo.set(r.numeroActivo, lista);
  }

  for (const [numeroActivo, listaRetornos] of retornosPorActivo) {
    const activo = await prisma.activo.findUnique({ where: { numeroActivo } });
    if (!activo) {
      console.warn(`RETORNO ignorado: no existe ningún activo con placa ${numeroActivo}`);
      continue;
    }

    const asignacionesAbiertas = await prisma.asignacion.findMany({
      where: { idActivo: activo.id, origenHistorico: true, fechaDevolucion: null },
      orderBy: { fechaAsignacion: 'asc' },
    });

    if (listaRetornos.length > asignacionesAbiertas.length) {
      console.warn(
        `Placa ${numeroActivo}: ${listaRetornos.length} retornos pero solo ${asignacionesAbiertas.length} asignaciones abiertas; se ignoran los retornos sobrantes.`,
      );
    }

    for (let i = 0; i < Math.min(listaRetornos.length, asignacionesAbiertas.length); i++) {
      const retorno = listaRetornos[i];
      const asignacion = asignacionesAbiertas[i];

      const observacionesDevolucion = combinarObservaciones(
        retorno.estadoDiadema ? `Estado: ${retorno.estadoDiadema}` : null,
        retorno.observacion,
        `Sede: ${retorno.sede}`,
        notaTecnico(retorno.tecnicoNombre, retorno.tecnicoDocumento, retorno.tecnicoCargo),
      );

      await prisma.asignacion.update({
        where: { id: asignacion.id },
        data: { fechaDevolucion: retorno.fecha, observacionesDevolucion },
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

  console.log(`Devoluciones aplicadas: ${devolucionesAplicadas}.`);

  // ---- Estado final de cada activo tocado: ASIGNADO si tiene una asignación abierta, si no DISPONIBLE ----
  let activosActualizados = 0;
  for (const [, activoRef] of activoCache) {
    const abierta = await prisma.asignacion.findFirst({
      where: { idActivo: activoRef.id, fechaDevolucion: null },
    });
    const idEstadoCorrecto = abierta ? estadoAsignado.id : estadoDisponible.id;
    const activoActual = await prisma.activo.findUniqueOrThrow({ where: { id: activoRef.id } });
    if (activoActual.idEstado !== idEstadoCorrecto) {
      await prisma.activo.update({ where: { id: activoRef.id }, data: { idEstado: idEstadoCorrecto } });
      activosActualizados++;
    }
  }

  console.log(`Estado final actualizado en ${activosActualizados} activos.`);
  console.log('Importación completada.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
