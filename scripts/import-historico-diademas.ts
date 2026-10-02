/**
 * Carga histórica de diademas desde uno o varios libros Excel ("Formato asignacion y retorno",
 * hojas ASIGNACION + RETORNO, una o varias sedes), con conciliación real entre asignaciones y
 * devoluciones (ver scripts/lib/conciliacion-diademas/motor.ts para las reglas de negocio).
 *
 * A diferencia de una versión anterior de este script, la conciliación NO asume que "la placa
 * devuelta = la placa asignada": cada asignación es un evento histórico independiente que se
 * concilia por cédula + placa + orden cronológico, contemplando el caso "persona devuelve una
 * diadema distinta a la asignada" (ver motor.ts) sin convertirlo en falsos positivos sobre el
 * patrón real y frecuente "CAMBIO DE DIADEMA" (reemplazo administrativo).
 *
 * Todos los libros que se pasen se conciliar GLOBALMENTE juntos (nunca archivo por archivo por
 * separado): el análisis real de los datos confirmó que hay cédulas y placas que aparecen en más
 * de un archivo/sede, así que aislar la conciliación por archivo perdería esos cruces.
 *
 * Decisiones de diseño relevantes (ver conversación de diseño para el detalle completo):
 * - Las Solicitudes BAJA/DESCUENTO/REVISION NO se auto-crean para casos irregulares históricos
 *   (a diferencia de AsignacionesService.devolver() en vivo): se fija directamente el estado
 *   final del Activo (DISPONIBLE/DADO_DE_BAJA/EN_REVISION) porque son hechos ya consumados en el
 *   pasado, no algo que un técnico esté resolviendo ahora mismo. RevisarDescuentosService (ya
 *   existente) sigue siendo la herramienta para decidir descuentos retroactivos sobre empleados
 *   inactivos, sin inundar la cola de aprobación con cientos de solicitudes históricas de una vez.
 * - Placas/cédulas que aparecen en más de una sede se reportan como advertencia (ver reporte.ts)
 *   pero se procesan igual: Activo.numeroActivo es único globalmente en el schema actual y no se
 *   inventa un scope por sede sin que el negocio lo confirme.
 *
 * Modo dry-run (no toca la base de datos, solo lee los Excel y escribe el reporte):
 *   pnpm run import:historico-diademas:dry-run -- "archivo1.xlsm" ["archivo2.xlsm" ...]
 *
 * Carga real (transaccional, idempotente — correr dos veces con los mismos archivos no duplica):
 *   pnpm run import:historico-diademas -- "archivo1.xlsm" ["archivo2.xlsm" ...] [--lote=1]
 */
import * as path from 'path';
import {
  ClasificacionMovimiento,
  EstadoActivo,
  EstadoDevolucion,
  EstadoLaboral,
  PrismaClient,
  RolNombre,
  TipoMovimiento,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { leerLibros } from './lib/conciliacion-diademas/lector-excel';
import { conciliar } from './lib/conciliacion-diademas/motor';
import { normalizarCedula, normalizarSede, combinarTextos, notaTecnico } from './lib/conciliacion-diademas/normalizadores';
import { escribirReporteDetallado, imprimirResumenConsola } from './lib/conciliacion-diademas/reporte';
import { FilaAsignacion, ParConciliado } from './lib/conciliacion-diademas/tipos';
import { normalizarMarcaDiadema } from './lib/normalizar-marca-diadema';

const prisma = new PrismaClient();

const ADMIN_IT_EMAIL = 'administrador.it@aqiassesflow.local';
const ADMIN_IT_NOMBRE = 'Administrador IT';
const CATEGORIA_DIADEMAS = 'Diademas';

// Resultados que dejan al activo listo para usarse de nuevo sin que un humano tenga que decidir
// nada más (hecho histórico ya resuelto: la persona lo devolvió bien, o devolvió la vieja el
// mismo día que recibió una nueva — ver motor.ts:esReemplazoAdministrativo).
const RESULTADOS_DISPONIBLE = new Set<ClasificacionMovimiento>([ClasificacionMovimiento.DEVOLUCION_OK]);

// Resultados que representan un daño/pérdida ya confirmado por el texto histórico: se fija baja
// directa (a diferencia del ciclo de vida en vivo, que abre una Solicitud — ver nota de diseño
// arriba: esto ya pasó, no es algo que alguien esté resolviendo ahora).
const RESULTADOS_BAJA_DIRECTA = new Set<ClasificacionMovimiento>([
  ClasificacionMovimiento.DANO_FISICO,
  ClasificacionMovimiento.DESGASTE_USO,
  ClasificacionMovimiento.DEFECTO,
  ClasificacionMovimiento.PERDIDA,
]);

// Resultados genuinamente ambiguos (identidad de la unidad no confirmada): quedan EN_REVISION
// para que un humano decida manualmente con los flujos ya existentes (/diademas, /solicitudes),
// nunca se auto-resuelven.
const RESULTADOS_EN_REVISION = new Set<ClasificacionMovimiento>([
  ClasificacionMovimiento.DIADEMA_DIFERENTE,
  ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA,
  ClasificacionMovimiento.SIN_PLACA_CONFIRMADA,
  ClasificacionMovimiento.PENDIENTE_REVISION,
]);

function parsearArgs(argv: string[]): { dryRun: boolean; numeroLote: number; rutas: string[] } {
  let dryRun = false;
  let numeroLote = 1;
  const rutas: string[] = [];
  for (const arg of argv) {
    if (arg === '--') continue; // separador de pnpm/npm entre el script y sus argumentos
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    const matchLote = arg.match(/^--lote=(\d+)$/);
    if (matchLote) {
      numeroLote = parseInt(matchLote[1], 10);
      continue;
    }
    rutas.push(arg);
  }
  return { dryRun, numeroLote, rutas };
}

async function main() {
  const { dryRun, numeroLote, rutas } = parsearArgs(process.argv.slice(2));
  if (rutas.length === 0) {
    console.error(
      'Uso: pnpm run import:historico-diademas[:dry-run] -- "archivo1.xlsm" ["archivo2.xlsm" ...] [--lote=1]',
    );
    process.exit(1);
  }

  console.log(`Leyendo ${rutas.length} archivo(s): ${rutas.map((r) => path.basename(r)).join(', ')}`);
  const lectura = leerLibros(rutas);
  console.log(
    `Filas leídas: ${lectura.asignaciones.length} asignaciones, ${lectura.retornos.length} retornos, ${lectura.omitidas.length} omitidas por datos incompletos.`,
  );

  const resultado = conciliar(lectura.asignaciones, lectura.retornos);
  imprimirResumenConsola(lectura, resultado);

  const directorioReportes = path.join(process.cwd(), 'reportes', 'diademas');
  const rutasReporte = escribirReporteDetallado(directorioReportes, lectura, resultado);
  console.log('Reporte detallado escrito en:');
  Object.values(rutasReporte).forEach((r) => console.log(`  ${r}`));

  if (dryRun) {
    console.log('\nModo dry-run: no se modificó la base de datos. Revisa el reporte antes de correr la carga real.');
    return;
  }

  await ejecutarCargaReal(resultado.pares, numeroLote, rutas);
}

// ---------------------------------------------------------------------------
// Carga real
// ---------------------------------------------------------------------------

async function ejecutarCargaReal(pares: ParConciliado[], numeroLote: number, rutas: string[]): Promise<void> {
  const categoria = await prisma.categoriaActivo.upsert({
    where: { nombreCategoria: CATEGORIA_DIADEMAS },
    update: {},
    create: { nombreCategoria: CATEGORIA_DIADEMAS },
  });
  const estados = Object.fromEntries(
    (await prisma.estado.findMany()).map((e) => [e.nombreEstado, e.id]),
  ) as Record<EstadoActivo, number>;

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
  console.log(`Usuario "${ADMIN_IT_NOMBRE}" listo (id ${adminIT.id}).`);

  const areaCache = new Map<string, number>();
  const loteCache = new Map<string, number>();
  const tipoActivoCache = new Map<string, number>();
  const empleadoCache = new Map<string, { id: number; identificacion: string }>();
  const activoCache = new Map<string, { id: number; idEstado: number }>();

  for (const e of await prisma.empleado.findMany({ select: { id: true, identificacion: true } })) {
    empleadoCache.set(normalizarCedula(e.identificacion), e);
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

  async function getOCrearLote(sedeOriginal: string, archivoOrigen: string): Promise<number | null> {
    const sede = normalizarSede(sedeOriginal);
    if (!sede) return null;
    const key = `${numeroLote}|${sede}`;
    if (loteCache.has(key)) return loteCache.get(key)!;
    const lote = await prisma.loteCarga.upsert({
      where: { numero_sede: { numero: numeroLote, sede } },
      update: {},
      create: { numero: numeroLote, sede, archivoOrigen: path.basename(archivoOrigen) },
    });
    loteCache.set(key, lote.id);
    return lote.id;
  }

  async function getOCrearTipoActivo(marcaCruda: string): Promise<number> {
    const identificadorPadre = normalizarMarcaDiadema(marcaCruda);
    if (tipoActivoCache.has(identificadorPadre)) return tipoActivoCache.get(identificadorPadre)!;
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

  /**
   * Igual regla que el script anterior: la sincronización del cubo de RRHH (ExcelEmpleadosService)
   * es la fuente autoritativa de estado laboral una vez que ya sincronizó a este empleado; el
   * Excel histórico no debe pisarla en una reimportación.
   */
  async function resolverEmpleado(fila: FilaAsignacion): Promise<number> {
    const clave = fila.cedula;
    const existente = empleadoCache.get(clave);
    const idArea = await getOCrearArea(fila.campana);

    if (existente) {
      const registro = await prisma.empleado.findUnique({ where: { id: existente.id }, select: { ultimaSincronizacion: true } });
      if (!registro?.ultimaSincronizacion) {
        await prisma.empleado.update({
          where: { id: existente.id },
          data: {
            nombre: fila.nombre,
            idArea: idArea ?? undefined,
            cargo: fila.cargo ?? undefined,
            estadoLaboral: fila.estatusAgente,
            fechaDesactivacion: fila.estatusAgente === EstadoLaboral.INACTIVO ? fila.fecha : undefined,
          },
        });
      }
      return existente.id;
    }

    const empleado = await prisma.empleado.create({
      data: {
        identificacion: fila.cedulaOriginal,
        nombre: fila.nombre,
        idArea: idArea ?? undefined,
        cargo: fila.cargo ?? undefined,
        estadoLaboral: fila.estatusAgente,
        fechaDesactivacion: fila.estatusAgente === EstadoLaboral.INACTIVO ? fila.fecha : undefined,
      },
    });
    empleadoCache.set(clave, empleado);
    return empleado.id;
  }

  async function getOCrearActivoPorPlaca(
    placa: string,
    fuente: { placaOriginal: string; marca: string; serial: string | null; fecha: Date; precio: number | null; sede: string; archivoOrigen: string },
  ): Promise<{ id: number; idEstado: number }> {
    const cacheado = activoCache.get(placa);
    if (cacheado) return cacheado;

    // numeroActivo se guarda SIEMPRE con la placa canónica (ver normalizarPlaca), nunca con el
    // texto tal cual lo escribió cada persona: es justamente lo que evita que "1528-40131",
    // "1528'40131" y "152840131" terminen como tres Activo distintos para la misma unidad física.
    let activo = await prisma.activo.findUnique({ where: { numeroActivo: placa } });

    if (!activo) {
      const idLoteCarga = await getOCrearLote(fuente.sede, fuente.archivoOrigen);
      let serial = fuente.serial;
      if (serial) {
        const otroConMismoSerial = await prisma.activo.findUnique({ where: { serial } });
        if (otroConMismoSerial) serial = null; // dato repetido en el Excel, no se fuerza (serial es @unique)
      }
      const idTipoActivo = await getOCrearTipoActivo(fuente.marca);
      activo = await prisma.activo.create({
        data: {
          numeroActivo: placa,
          idCategoriaActivo: categoria.id,
          idLoteCarga: idLoteCarga ?? undefined,
          idTipoActivo,
          serial: serial ?? undefined,
          fechaIngreso: fuente.fecha,
          valorActivo: fuente.precio ?? undefined,
          idEstado: estados.DISPONIBLE,
        },
      });
      await prisma.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: adminIT.id,
          accion: 'INGRESO',
          detalles: { origen: 'carga_historica_diademas_excel', lote: numeroLote, placaOriginalExcel: fuente.placaOriginal },
        },
      });
    }

    const entrada = { id: activo.id, idEstado: activo.idEstado };
    activoCache.set(placa, entrada);
    return entrada;
  }

  let asignacionesCreadas = 0;
  let asignacionesExistentes = 0;
  let devolucionesAplicadas = 0;
  let erroresPorFila = 0;

  const paresOrdenados = [...pares].sort((a, b) => a.asignacion.fecha.getTime() - b.asignacion.fecha.getTime());

  for (const par of paresOrdenados) {
    try {
      await procesarPar(par, {
        resolverEmpleado,
        getOCrearActivoPorPlaca,
        adminIT: { id: adminIT.id },
        estados,
      });
      asignacionesCreadas++;
      if (par.retorno) devolucionesAplicadas++;
    } catch (err) {
      if (err instanceof AsignacionYaExisteError) {
        asignacionesExistentes++;
        continue;
      }
      erroresPorFila++;
      console.error(
        `[ERROR] archivo=${par.asignacion.archivoOrigen} hoja=${par.asignacion.hojaOrigen} fila=${par.asignacion.filaExcel} cedula=${par.cedula} placa=${par.asignacion.placaOriginal}:`,
        err,
      );
    }
  }

  console.log(
    `\nAsignaciones: ${asignacionesCreadas} creadas, ${asignacionesExistentes} ya existían (rerun idempotente), ${erroresPorFila} con error (ver arriba).`,
  );
  console.log(`Devoluciones aplicadas: ${devolucionesAplicadas}.`);

  const validacion = await validarResultados(categoria.id);
  console.log('\n===== VALIDACIÓN DE RESULTADOS =====');
  console.log('Total diademas:', validacion.total);
  console.log('Por estado:', validacion.porEstado);
  console.log('=====================================\n');
  console.log('Importación completada.');
}

class AsignacionYaExisteError extends Error {}

interface ContextoPar {
  resolverEmpleado: (fila: FilaAsignacion) => Promise<number>;
  getOCrearActivoPorPlaca: (
    placa: string,
    fuente: { placaOriginal: string; marca: string; serial: string | null; fecha: Date; precio: number | null; sede: string; archivoOrigen: string },
  ) => Promise<{ id: number; idEstado: number }>;
  adminIT: { id: number };
  estados: Record<EstadoActivo, number>;
}

async function procesarPar(par: ParConciliado, ctx: ContextoPar): Promise<void> {
  const { asignacion, retorno, resultado } = par;
  const idEmpleado = await ctx.resolverEmpleado(asignacion);
  const activo = await ctx.getOCrearActivoPorPlaca(asignacion.placa!, {
    placaOriginal: asignacion.placaOriginal,
    marca: asignacion.marca,
    serial: asignacion.serial,
    fecha: asignacion.fecha,
    precio: asignacion.precio,
    sede: asignacion.sede,
    archivoOrigen: asignacion.archivoOrigen,
  });

  const existente = await prisma.asignacion.findFirst({
    where: { idActivo: activo.id, idEmpleado, fechaAsignacion: asignacion.fecha, origenHistorico: true },
  });
  if (existente && existente.fechaDevolucion) {
    throw new AsignacionYaExisteError(); // ya se cargó completa en una corrida anterior
  }

  const observacionesEntrega = combinarTextos(
    asignacion.observacion,
    `Sede: ${asignacion.sede}`,
    `Procedimiento: ${asignacion.procedimiento}`,
    notaTecnico(asignacion.tecnicoNombre, asignacion.tecnicoDocumento, asignacion.tecnicoCargo),
  );

  let idAsignacion: number;
  if (existente) {
    idAsignacion = existente.id;
  } else {
    const nueva = await prisma.$transaction(async (tx) => {
      const creada = await tx.asignacion.create({
        data: {
          idActivo: activo.id,
          idEmpleado,
          fechaAsignacion: asignacion.fecha,
          observacionesEntrega,
          origenHistorico: true,
          tipoAsignacion: asignacion.tipoAsignacion,
        },
      });
      await tx.acta.create({
        data: { idAsignacion: creada.id, tipoMovimiento: TipoMovimiento.ASIGNACION, generadoPorUsuario: ctx.adminIT.id, fechaGeneracion: asignacion.fecha },
      });
      await tx.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: ctx.adminIT.id,
          accion: 'ASIGNACION_HISTORICA',
          fechaAccion: asignacion.fecha,
          detalles: { idAsignacion: creada.id, idEmpleado, tipoDiadema: asignacion.tipoDiadema },
        },
      });
      return creada;
    });
    idAsignacion = nueva.id;
  }

  if (!retorno) return; // SIN_DEVOLUCION: el estado final del activo se decide en validarResultados()/recalcularEstados()

  let idActivoRecibido: number | undefined;
  if (retorno.placa && retorno.placa !== asignacion.placa && !par.esReemplazoAdministrativo) {
    // Solo se resuelve/crea la unidad recibida cuando de verdad se trata como una unidad distinta
    // a investigar (DIADEMA_DIFERENTE / SIN_PLACA_NO_IDENTIFICADA con placa igualmente presente).
    // En el reemplazo administrativo NO se crea nada aquí: la unidad "nueva" ya se registra sola
    // como su propia fila de ASIGNACION en el mismo dataset.
    const recibido = await ctx.getOCrearActivoPorPlaca(retorno.placa, {
      placaOriginal: retorno.placaOriginal,
      marca: 'No especificada',
      serial: null,
      fecha: retorno.fecha,
      precio: null,
      sede: retorno.sede,
      archivoOrigen: retorno.archivoOrigen,
    });
    idActivoRecibido = recibido.id;
  }

  const diademaFuncional = resultado === ClasificacionMovimiento.DEVOLUCION_OK ? true : RESULTADOS_BAJA_DIRECTA.has(resultado) ? false : null;

  await prisma.$transaction(async (tx) => {
    await tx.asignacion.update({
      where: { id: idAsignacion },
      data: {
        fechaDevolucion: retorno.fecha,
        observacionesDevolucion: combinarTextos(
          retorno.estadoDiademaTexto ? `Estado: ${retorno.estadoDiademaTexto}` : null,
          retorno.observacion,
          `Sede: ${retorno.sede}`,
          notaTecnico(retorno.tecnicoNombre, retorno.tecnicoDocumento, retorno.tecnicoCargo),
        ),
        estadoDevolucion: resultado === ClasificacionMovimiento.DEVOLUCION_OK ? EstadoDevolucion.SIN_NOVEDAD : EstadoDevolucion.CON_NOVEDAD,
        clasificacionObservacion: resultado,
        idActivoRecibido,
        placaCoincide: par.placaCoincide ?? undefined,
        diademaFuncional: diademaFuncional ?? undefined,
      },
    });

    await tx.acta.create({
      data: { idAsignacion, tipoMovimiento: TipoMovimiento.DEVOLUCION, generadoPorUsuario: ctx.adminIT.id, fechaGeneracion: retorno.fecha },
    });

    const nuevoEstadoActivo = RESULTADOS_DISPONIBLE.has(resultado)
      ? ctx.estados.DISPONIBLE
      : RESULTADOS_BAJA_DIRECTA.has(resultado)
        ? ctx.estados.DADO_DE_BAJA
        : RESULTADOS_EN_REVISION.has(resultado)
          ? ctx.estados.EN_REVISION
          : null;

    if (nuevoEstadoActivo !== null) {
      const actual = await tx.activo.findUnique({ where: { id: activo.id }, select: { idEstado: true } });
      if (actual?.idEstado !== ctx.estados.DADO_DE_BAJA) {
        // Irreversible (misma regla que ActivosService.cambiarEstado()): si ya está DADO_DE_BAJA
        // por otra razón, no se vuelve a mover.
        await tx.activo.update({ where: { id: activo.id }, data: { idEstado: nuevoEstadoActivo } });
      }
    }

    await tx.historialActivo.create({
      data: {
        idActivo: activo.id,
        idUsuario: ctx.adminIT.id,
        accion: 'DEVOLUCION_HISTORICA',
        fechaAccion: retorno.fecha,
        detalles: { idAsignacion, resultado, idActivoRecibido: idActivoRecibido ?? null, placaCoincide: par.placaCoincide, esReemplazoAdministrativo: par.esReemplazoAdministrativo },
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Validación final: recalcula el estado de cada diadema a partir de su última asignación real en
// BD (no solo las tocadas en esta corrida), igual que la versión anterior de este script, para
// que también corrija datos de corridas previas a que existieran estos campos.
// ---------------------------------------------------------------------------

async function validarResultados(idCategoria: number): Promise<{ total: number; porEstado: Record<string, number> }> {
  const activos = await prisma.activo.findMany({ where: { idCategoriaActivo: idCategoria }, include: { estado: true } });
  const estadoAsignado = await prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.ASIGNADO } });
  const estadoDadoBaja = await prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DADO_DE_BAJA } });

  const porEstado: Record<string, number> = {};
  for (const activo of activos) {
    if (activo.idEstado !== estadoDadoBaja.id) {
      const ultima = await prisma.asignacion.findFirst({
        where: { idActivo: activo.id },
        orderBy: [{ fechaAsignacion: 'desc' }, { id: 'desc' }],
      });
      if (ultima && !ultima.fechaDevolucion && activo.idEstado !== estadoAsignado.id) {
        await prisma.activo.update({ where: { id: activo.id }, data: { idEstado: estadoAsignado.id } });
        activo.idEstado = estadoAsignado.id;
      }
    }
    const nombreEstado = activo.idEstado === estadoAsignado.id ? EstadoActivo.ASIGNADO : activo.estado.nombreEstado;
    porEstado[nombreEstado] = (porEstado[nombreEstado] ?? 0) + 1;
  }

  return { total: activos.length, porEstado };
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
