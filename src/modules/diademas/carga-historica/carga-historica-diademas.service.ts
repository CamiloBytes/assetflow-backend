import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClasificacionMovimiento, EstadoActivo, EstadoDevolucion, EstadoLaboral, TipoMovimiento } from '@prisma/client';
import * as path from 'node:path';
import { PrismaService } from '../../../prisma/prisma.service';
import { leerLibros, leerLibrosDesdeBuffers, ResultadoLectura } from '../../../../scripts/lib/conciliacion-diademas/lector-excel';
import { conciliar } from '../../../../scripts/lib/conciliacion-diademas/motor';
import { escribirReporteDetallado } from '../../../../scripts/lib/conciliacion-diademas/reporte';
import {
  combinarTextos,
  normalizarCedula,
  notaTecnico,
} from '../../../../scripts/lib/conciliacion-diademas/normalizadores';
import {
  FilaAsignacion,
  ParConciliado,
  ResultadoConciliacion,
} from '../../../../scripts/lib/conciliacion-diademas/tipos';
import { normalizarMarcaDiadema } from '../../../../scripts/lib/normalizar-marca-diadema';

const CATEGORIA_DIADEMAS = 'Diademas';

// Proveedor al que se asocian los lotes de carga histórica (el inventario que ya existía antes
// del sistema, no una compra formal). Se crea si no existe (find-or-create por NIT).
export const PROVEEDOR_CARGA_HISTORICA = { nombre: 'CARGA HISTÓRICA', nit: '900.532.450-9' };

/**
 * Resumen que se persiste en `CargaHistorica.resumen` y se devuelve al frontend.
 */
export interface ResumenCargaHistorica {
  totalAsignaciones: number;
  totalRetornos: number;
  conciliados: Record<string, number>;
  retornosOrfanos: number;
  duplicadosAsignacion: number;
  duplicadosRetorno: number;
  anomalias: number;
  hojas: ResultadoLectura['hojas'];
  omitidas: number;
  creadas: number;
  yaExistian: number;
  devoluciones: number;
  erroresPorFila: number;
  activosTotales: number;
  activosPorEstado: Record<string, number>;
}

export interface ResultadoCargaHistorica {
  resumen: ResumenCargaHistorica;
  rutasReporte: ReturnType<typeof escribirReporteDetallado> | null;
}

/**
 * Carga histórica de diademas desde los Excel "Formato asignación y retorno" (hojas ASIGNACION +
 * RETORNO, una o varias sedes). Es la versión inyectable (¡no CLI!) del script
 * scripts/import-historico-diademas.ts: mismo motor de conciliación y mismas reglas de negocio,
 * pero pensada para correr en segundo plano desde un endpoint HTTP (ver CargaHistoricaService),
 * con el archivo ya en memoria (multipart) o desde disco (el script).
 *
 * POR QUÉ EXISTE ESTA CLASE Y NO SOLO EL SCRIPT: el endpoint no puede invocar el script (vive en
 * scripts/, no se compila al dist y no tiene inyección de dependencias). Aquí se reutiliza el
 * mismo código puro de conciliación (scripts/lib/conciliacion-diademas/*) para que ambos caminos
 * —CLI y HTTP— apliquen exactamente las mismas reglas, sin duplicarlas.
 *
 * Regla de lote CORREGIDA respecto al script original: el lote se identifica SOLO por `numero`
 * (no por numero+sede), así "--lote=1" deja TODAS las unidades del archivo en el LoteCarga #1,
 * sin importar la sede de cada fila. El LoteCarga queda enlazado al proveedor de carga histórica.
 */
@Injectable()
export class CargaHistoricaDiademasService {
  private readonly logger = new Logger(CargaHistoricaDiademasService.name);

  constructor(
    private readonly prisma: PrismaService,
    // Opcional para que el script CLI pueda instanciar el servicio sin Nest (new CargaHistoricaDiademasService(prisma)).
    @Optional() private readonly config?: ConfigService,
  ) {}

  /**
   * Carpeta donde se escriben los CSV de auditoría. En runtime (endpoint) va DENTRO del
   * almacenamiento persistente configurado (ACTAS_STORAGE_PATH), que es escribible por el usuario
   * no-root del contenedor; el `cwd` de la app NO lo es. El script, que corre en el host, sigue
   * usando ./reportes/diademas (no tiene ACTAS_STORAGE_PATH y no le aplica el bind mount).
   */
  private directorioReportes(): string {
    const raiz = this.config?.get<string>('ACTAS_STORAGE_PATH')?.trim();
    if (raiz) return path.join(raiz, 'reportes', 'diademas');
    return path.join(process.cwd(), 'reportes', 'diademas');
  }

  /** Lanza la carga desde archivos subidos en memoria (endpoint multipart). */
  async importarDesdeBuffers(
    archivos: { nombre: string; buffer: Buffer }[],
    numeroLote: number,
    usuarioId: number,
  ): Promise<ResultadoCargaHistorica> {
    const lectura = leerLibrosDesdeBuffers(archivos);
    const resultado = conciliar(lectura.asignaciones, lectura.retornos);
    return this.ejecutarCargaReal(lectura, resultado, numeroLote, usuarioId);
  }

  /** Lanza la carga desde rutas en disco (script CLI). */
  async importarDesdeRutas(rutas: string[], numeroLote: number, usuarioId: number): Promise<ResultadoCargaHistorica> {
    const lectura = leerLibros(rutas);
    const resultado = conciliar(lectura.asignaciones, lectura.retornos);
    return this.ejecutarCargaReal(lectura, resultado, numeroLote, usuarioId);
  }

  private async ejecutarCargaReal(
    lectura: ResultadoLectura,
    resultado: ResultadoConciliacion,
    numeroLote: number,
    usuarioId: number,
  ): Promise<ResultadoCargaHistorica> {
    const categoria = await this.prisma.categoriaActivo.upsert({
      where: { nombreCategoria: CATEGORIA_DIADEMAS },
      update: {},
      create: { nombreCategoria: CATEGORIA_DIADEMAS },
    });
    const estados = Object.fromEntries((await this.prisma.estado.findMany()).map((e) => [e.nombreEstado, e.id])) as Record<EstadoActivo, number>;

    // Proveedor del lote de carga histórica (find-or-create por NIT).
    const proveedor = await this.prisma.proveedor.upsert({
      where: { nit: PROVEEDOR_CARGA_HISTORICA.nit },
      update: {},
      create: { nombre: PROVEEDOR_CARGA_HISTORICA.nombre, nit: PROVEEDOR_CARGA_HISTORICA.nit },
    });

    // El usuario que ve el historial (HistorialActivo.idUsuario / Acta.generadoPorUsuario) es el
    // que disparó la carga; el script usa un usuario técnico fijo. `usuarioId` viene del JWT.
    const idUsuario = usuarioId;

    // La sede del Excel es texto libre: se resuelve contra el catálogo (código y alias) sin distinguir
    // mayúsculas ni tildes. Lo que no coincide queda sin sede (no se frena una carga histórica por un
    // dato sucio) y se avisa una vez por texto para completarlo luego.
    const quitarTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
    const sedePorTexto = new Map<string, number>();
    for (const s of await this.prisma.sede.findMany({ include: { alias: true } })) {
      sedePorTexto.set(quitarTildes(s.codigo), s.id);
      for (const a of s.alias) sedePorTexto.set(quitarTildes(a.alias), s.id);
    }
    const sedesSinResolver = new Set<string>();
    const resolverIdSede = (texto: string): number | undefined => {
      const id = sedePorTexto.get(quitarTildes(texto));
      if (id === undefined && texto.trim() && !sedesSinResolver.has(texto)) {
        sedesSinResolver.add(texto);
        this.logger.warn(`Carga histórica: la sede "${texto}" no coincide con ninguna sede del catálogo; esos activos quedan sin sede.`);
      }
      return id;
    };

    const areaCache = new Map<string, number>();
    const loteCache = new Map<string, number>();
    const tipoActivoCache = new Map<string, number>();
    const empleadoCache = new Map<string, { id: number; identificacion: string }>();
    const activoCache = new Map<string, { id: number; idEstado: number }>();

    for (const e of await this.prisma.empleado.findMany({ select: { id: true, identificacion: true } })) {
      empleadoCache.set(normalizarCedula(e.identificacion), e);
    }

    const getOCrearArea = async (nombre: string | null): Promise<number | null> => {
      if (!nombre) return null;
      const key = nombre.toUpperCase();
      const cacheado = areaCache.get(key);
      if (cacheado) return cacheado;
      let area = await this.prisma.area.findFirst({ where: { nombre: key } });
      if (!area) area = await this.prisma.area.create({ data: { nombre: key } });
      areaCache.set(key, area.id);
      return area.id;
    };

    // CORREGIDO: la clave del lote es SOLO el número, no numero+sede. Un lote = un archivo, con
    // todas sus unidades juntas aunque el archivo traiga varias sedes.
    const getOCrearLote = async (archivoOrigen: string): Promise<number> => {
      const cacheado = loteCache.get(String(numeroLote));
      if (cacheado) return cacheado;
      const lote = await this.prisma.loteCarga.upsert({
        where: { numero_sede: { numero: numeroLote, sede: 'HISTORICO' } },
        update: { idProveedor: proveedor.id },
        create: {
          numero: numeroLote,
          sede: 'HISTORICO',
          idProveedor: proveedor.id,
          archivoOrigen: path.basename(archivoOrigen),
        },
      });
      loteCache.set(String(numeroLote), lote.id);
      return lote.id;
    };

    const getOCrearTipoActivo = async (marcaCruda: string): Promise<number> => {
      const identificadorPadre = normalizarMarcaDiadema(marcaCruda);
      const cacheado = tipoActivoCache.get(identificadorPadre);
      if (cacheado) return cacheado;
      const tipoActivo = await this.prisma.tipoActivo.upsert({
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
    };

    // La sincronización con la base de empleados es la fuente autoritativa del estado laboral una vez que
    // ya sincronizó a ese empleado; el Excel histórico no debe pisarla en una reimportación.
    const resolverEmpleado = async (fila: FilaAsignacion): Promise<number> => {
      const clave = fila.cedula;
      const existente = empleadoCache.get(clave);
      const idArea = await getOCrearArea(fila.campana);

      if (existente) {
        const registro = await this.prisma.empleado.findUnique({ where: { id: existente.id }, select: { ultimaSincronizacion: true } });
        if (!registro?.ultimaSincronizacion) {
          await this.prisma.empleado.update({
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

      const empleado = await this.prisma.empleado.create({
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
    };

    const getOCrearActivoPorPlaca = async (
      placa: string,
      fuente: { placaOriginal: string; marca: string; serial: string | null; fecha: Date; precio: number | null; sede: string; archivoOrigen: string },
    ): Promise<{ id: number; idEstado: number }> => {
      const cacheado = activoCache.get(placa);
      if (cacheado) return cacheado;

      let activo = await this.prisma.activo.findUnique({ where: { numeroActivo: placa } });

      if (!activo) {
        const idLoteCarga = await getOCrearLote(fuente.archivoOrigen);
        let serial = fuente.serial;
        if (serial) {
          const otroConMismoSerial = await this.prisma.activo.findUnique({ where: { serial } });
          if (otroConMismoSerial) serial = null; // dato repetido en el Excel, no se fuerza (serial es @unique)
        }
        const idTipoActivo = await getOCrearTipoActivo(fuente.marca);
        activo = await this.prisma.activo.create({
          data: {
            numeroActivo: placa,
            idCategoriaActivo: categoria.id,
            idSede: resolverIdSede(fuente.sede),
            idLoteCarga,
            idTipoActivo,
            serial: serial ?? undefined,
            fechaIngreso: fuente.fecha,
            valorActivo: fuente.precio ?? undefined,
            idEstado: estados.DISPONIBLE,
          },
        });
        await this.prisma.historialActivo.create({
          data: {
            idActivo: activo.id,
            idUsuario,
            accion: 'INGRESO',
            detalles: { origen: 'carga_historica_diademas_excel', lote: numeroLote, placaOriginalExcel: fuente.placaOriginal },
          },
        });
      }

      const entrada = { id: activo.id, idEstado: activo.idEstado };
      activoCache.set(placa, entrada);
      return entrada;
    };

    let asignacionesCreadas = 0;
    let asignacionesExistentes = 0;
    let devolucionesAplicadas = 0;
    let erroresPorFila = 0;

    const paresOrdenados = [...resultado.pares].sort((a, b) => a.asignacion.fecha.getTime() - b.asignacion.fecha.getTime());

    for (const par of paresOrdenados) {
      try {
        await this.procesarPar(par, { resolverEmpleado, getOCrearActivoPorPlaca, idUsuario, estados });
        asignacionesCreadas++;
        if (par.retorno) devolucionesAplicadas++;
      } catch (err) {
        if (err instanceof AsignacionYaExisteError) {
          asignacionesExistentes++;
          continue;
        }
        erroresPorFila++;
        this.logger.error(
          `[CARGA HISTÓRICA] archivo=${par.asignacion.archivoOrigen} hoja=${par.asignacion.hojaOrigen} fila=${par.asignacion.filaExcel} cedula=${par.cedula} placa=${par.asignacion.placaOriginal}: ${(err as Error).message}`,
        );
      }
    }

    const validacion = await this.validarResultados(categoria.id);

    // Los CSVs son auditoría secundaria: si no se pueden escribir (p. ej. carpeta de reportes no
    // configurada o sin permisos), la carga NO debe fallar — los datos ya quedaron en BD, que es lo
    // importante. Se registra en el log y se sigue.
    let rutasReporte: ReturnType<typeof escribirReporteDetallado> | null = null;
    try {
      rutasReporte = escribirReporteDetallado(this.directorioReportes(), lectura, resultado);
    } catch (err) {
      this.logger.warn(`No se pudieron escribir los CSV de auditoría de la carga histórica lote ${numeroLote}: ${(err as Error).message}`);
    }

    const resumen: ResumenCargaHistorica = {
      ...resultado.resumen,
      hojas: lectura.hojas,
      omitidas: lectura.omitidas.length,
      creadas: asignacionesCreadas,
      yaExistian: asignacionesExistentes,
      devoluciones: devolucionesAplicadas,
      erroresPorFila,
      activosTotales: validacion.total,
      activosPorEstado: validacion.porEstado,
    };

    this.logger.log(
      `Carga histórica lote ${numeroLote}: ${asignacionesCreadas} asignaciones creadas, ${asignacionesExistentes} ya existían, ${devolucionesAplicadas} devoluciones, ${erroresPorFila} errores por fila.`,
    );

    return { resumen, rutasReporte };
  }

  private async procesarPar(par: ParConciliado, ctx: ContextoPar): Promise<void> {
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

    const existente = await this.prisma.asignacion.findFirst({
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
      const nueva = await this.prisma.$transaction(async (tx) => {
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
          data: { idAsignacion: creada.id, tipoMovimiento: TipoMovimiento.ASIGNACION, generadoPorUsuario: ctx.idUsuario, fechaGeneracion: asignacion.fecha },
        });
        await tx.historialActivo.create({
          data: {
            idActivo: activo.id,
            idUsuario: ctx.idUsuario,
            accion: 'ASIGNACION_HISTORICA',
            fechaAccion: asignacion.fecha,
            detalles: { idAsignacion: creada.id, idEmpleado, tipoDiadema: asignacion.tipoDiadema },
          },
        });
        return creada;
      });
      idAsignacion = nueva.id;
    }

    if (!retorno) return; // SIN_DEVOLUCION: el estado final del activo se decide en validarResultados()

    let idActivoRecibido: number | undefined;
    if (retorno.placa && retorno.placa !== asignacion.placa && !par.esReemplazoAdministrativo) {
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

    await this.prisma.$transaction(async (tx) => {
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
        data: { idAsignacion, tipoMovimiento: TipoMovimiento.DEVOLUCION, generadoPorUsuario: ctx.idUsuario, fechaGeneracion: retorno.fecha },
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
          // Irreversible (misma regla que ActivosService.cambiarEstado()).
          await tx.activo.update({ where: { id: activo.id }, data: { idEstado: nuevoEstadoActivo } });
        }
      }

      await tx.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: ctx.idUsuario,
          accion: 'DEVOLUCION_HISTORICA',
          fechaAccion: retorno.fecha,
          detalles: { idAsignacion, resultado, idActivoRecibido: idActivoRecibido ?? null, placaCoincide: par.placaCoincide, esReemplazoAdministrativo: par.esReemplazoAdministrativo },
        },
      });
    });
  }

  /**
   * Recalcula el estado de cada diadema a partir de su última asignación real en BD (no solo las
   * tocadas en esta corrida), igual que el script, para corregir datos de corridas previas.
   */
  private async validarResultados(idCategoria: number): Promise<{ total: number; porEstado: Record<string, number> }> {
    const activos = await this.prisma.activo.findMany({ where: { idCategoriaActivo: idCategoria }, include: { estado: true } });
    const estadoAsignado = await this.prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.ASIGNADO } });
    const estadoDadoBaja = await this.prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DADO_DE_BAJA } });

    const porEstado: Record<string, number> = {};
    for (const activo of activos) {
      if (activo.idEstado !== estadoDadoBaja.id) {
        const ultima = await this.prisma.asignacion.findFirst({
          where: { idActivo: activo.id },
          orderBy: [{ fechaAsignacion: 'desc' }, { id: 'desc' }],
        });
        if (ultima && !ultima.fechaDevolucion && activo.idEstado !== estadoAsignado.id) {
          await this.prisma.activo.update({ where: { id: activo.id }, data: { idEstado: estadoAsignado.id } });
          activo.idEstado = estadoAsignado.id;
        }
      }
      const nombreEstado = activo.idEstado === estadoAsignado.id ? EstadoActivo.ASIGNADO : activo.estado.nombreEstado;
      porEstado[nombreEstado] = (porEstado[nombreEstado] ?? 0) + 1;
    }

    return { total: activos.length, porEstado };
  }
}

class AsignacionYaExisteError extends Error {}

interface ContextoPar {
  resolverEmpleado: (fila: FilaAsignacion) => Promise<number>;
  getOCrearActivoPorPlaca: (
    placa: string,
    fuente: { placaOriginal: string; marca: string; serial: string | null; fecha: Date; precio: number | null; sede: string; archivoOrigen: string },
  ) => Promise<{ id: number; idEstado: number }>;
  idUsuario: number;
  estados: Record<EstadoActivo, number>;
}

// Mismos conjuntos de clasificación que el script (ver import-historico-diademas.ts): hechos
// históricos ya consumados, no se auto-crean Solicitudes.
const RESULTADOS_DISPONIBLE = new Set<ClasificacionMovimiento>([ClasificacionMovimiento.DEVOLUCION_OK]);
const RESULTADOS_BAJA_DIRECTA = new Set<ClasificacionMovimiento>([
  ClasificacionMovimiento.DANO_FISICO,
  ClasificacionMovimiento.DESGASTE_USO,
  ClasificacionMovimiento.DEFECTO,
  ClasificacionMovimiento.PERDIDA,
]);
const RESULTADOS_EN_REVISION = new Set<ClasificacionMovimiento>([
  ClasificacionMovimiento.DIADEMA_DIFERENTE,
  ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA,
  ClasificacionMovimiento.SIN_PLACA_CONFIRMADA,
  ClasificacionMovimiento.PENDIENTE_REVISION,
]);
