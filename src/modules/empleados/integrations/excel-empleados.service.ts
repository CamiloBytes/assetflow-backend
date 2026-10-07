import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EstadoLaboral, Prisma } from '@prisma/client';
import * as path from 'node:path';
import * as XLSX from 'xlsx';
import { PrismaService } from '../../../prisma/prisma.service';
import { resolverRutaExcelConfinada } from '../../../common/utils/ruta-excel.util';
import { EmpleadosService, ResultadoDeteccionContratacion } from '../empleados.service';

// Columnas reales del cubo de RRHH (hoja "Consulta1"). Si el archivo no trae exactamente
// estos nombres de columna, se detiene la sincronización (ver validarColumnas).
const COLUMNAS_REQUERIDAS = [
  'Nombre_Agente',
  'identificacion',
  'Winuser',
  'campana',
  'Estado',
  'Fecha_de_contratación',
  'Fecha_de_retiro',
  'sede',
  'ciudad',
  'IdEmployee_Request',
] as const;

interface FilaCuboExcel {
  Nombre_Agente: unknown;
  identificacion: unknown;
  Winuser: unknown;
  campana: unknown;
  Estado: unknown;
  Fecha_de_contratación: unknown;
  Fecha_de_retiro: unknown;
  sede: unknown;
  ciudad: unknown;
  IdEmployee_Request: unknown;
}

interface EmpleadoCubo {
  identificacion: string;
  nombre: string;
  campana: string | null;
  estadoLaboral: EstadoLaboral;
  winuser: string | null;
  idEmployeeRequest: string | null;
  sede: string | null;
  ciudad: string | null;
  fechaContratacion: Date | null;
}

export interface ResumenSincronizacionCubo {
  archivo: string;
  totalFilas: number;
  nuevos: number;
  actualizados: number;
  retirados: number;
  sinCambios: number;
  inconsistencias: string[];
  detectadosParaAprobacion: number;
  detallesDeteccion: ResultadoDeteccionContratacion[];
}

function limpiar(valor: unknown): string {
  return (valor ?? '').toString().trim();
}

function limpiarONull(valor: unknown): string | null {
  const v = limpiar(valor);
  return v ? v : null;
}

// El cubo no tiene una "identificacion" 100% consistente entre fuentes (ceros a la izquierda
// distintos según el sistema de origen); se normaliza SOLO para matchear, nunca para guardar.
function normalizarIdentificacion(valor: string): string {
  const soloDigitos = valor.replace(/\D/g, '');
  const sinCeros = soloDigitos.replace(/^0+/, '');
  return sinCeros || soloDigitos || valor.trim().toUpperCase();
}

// Fechas del cubo vienen como texto "M/D/YY". "1/1/80" es un valor centinela de "sin fecha"
// usado por el sistema de origen, no una fecha real.
function parseFechaCubo(valor: unknown): Date | null {
  const texto = limpiar(valor);
  const m = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const mes = parseInt(m[1], 10);
  const dia = parseInt(m[2], 10);
  let anio = parseInt(m[3], 10);
  if (anio < 100) anio += anio < 50 ? 2000 : 1900;
  if (anio === 1980 && mes === 1 && dia === 1) return null; // centinela "sin fecha"
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function parseEstadoLaboral(valor: unknown): EstadoLaboral | null {
  const v = limpiar(valor).toUpperCase();
  if (v === 'ACTIVO') return EstadoLaboral.ACTIVO;
  if (v === 'RETIRADO') return EstadoLaboral.INACTIVO;
  return null; // valor no reconocido: se reporta como inconsistencia, no se asume nada
}

@Injectable()
export class ExcelEmpleadosService {
  private readonly logger = new Logger(ExcelEmpleadosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly empleadosService: EmpleadosService,
  ) {}

  private resolverRutaCubo(filePathOverride?: string): string {
    // Sin override, la ruta viene de CUBO_EMPLEADOS_PATH, que es configuración del servidor y no
    // entrada del cliente: se respeta tal cual. Con override, el valor viene del cuerpo de la
    // petición y se confina a la raíz de importaciones.
    if (!filePathOverride) {
      const ruta = this.config.get<string>('CUBO_EMPLEADOS_PATH');
      if (!ruta) {
        throw new BadRequestException(
          'No hay ruta configurada para el cubo de empleados. Define CUBO_EMPLEADOS_PATH en el .env o envía filePath explícitamente.',
        );
      }
      return ruta;
    }

    const raiz = this.config.get<string>('IMPORTES_XLSX_PATH') ?? path.join(process.cwd(), 'uploads', 'importaciones');
    return resolverRutaExcelConfinada(filePathOverride, raiz);
  }

  private validarColumnas(header: unknown[]): void {
    const presentes = new Set(header.map((h) => limpiar(h)));
    const faltantes = COLUMNAS_REQUERIDAS.filter((c) => !presentes.has(c));
    if (faltantes.length > 0) {
      throw new BadRequestException(
        `El cubo de empleados no tiene el formato esperado. Faltan las columnas: ${faltantes.join(', ')}.`,
      );
    }
  }

  private async obtenerOCrearArea(nombre: string | null, cache: Map<string, number>): Promise<number | null> {
    if (!nombre) return null;
    const key = nombre.toUpperCase();
    if (cache.has(key)) return cache.get(key)!;
    let area = await this.prisma.area.findFirst({ where: { nombre: key } });
    if (!area) area = await this.prisma.area.create({ data: { nombre: key } });
    cache.set(key, area.id);
    return area.id;
  }

  /**
   * Sincroniza empleados desde el cubo de RRHH (por ahora, la copia local configurada en
   * CUBO_EMPLEADOS_PATH; el día que llegue el cubo original solo cambia esa ruta). Es de SOLO
   * LECTURA sobre el Excel: nunca se escribe/sobrescribe el archivo fuente.
   *
   * Identidad del empleado = "identificacion" (única y confiable en los datos reales).
   * IdEmployee_Request y Winuser se guardan como referencia, NO se usan para matchear: en el
   * cubo real, IdEmployee_Request se repite entre personas distintas (es un id de requisición/
   * posición, no de empleado).
   */
  async sincronizarDesdeArchivo(filePathOverride?: string): Promise<ResumenSincronizacionCubo> {
    const filePath = this.resolverRutaCubo(filePathOverride);
    this.logger.log(`Sincronizando cubo de empleados desde ${filePath} (solo lectura)`);

    const workbook = XLSX.readFile(filePath, { cellDates: false });
    const hoja = workbook.Sheets[workbook.SheetNames[0]];
    const filasCrudas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, raw: false, defval: '' });
    this.validarColumnas(filasCrudas[0] ?? []);

    const filas = XLSX.utils.sheet_to_json<FilaCuboExcel>(hoja, { raw: false, defval: '' });

    const inconsistencias: string[] = [];
    const registros: EmpleadoCubo[] = [];
    const vistasEnArchivo = new Set<string>();

    filas.forEach((fila, i) => {
      const filaNum = i + 2; // +1 por índice 0, +1 por la fila de encabezado
      const identificacionCruda = limpiar(fila.identificacion);
      if (!identificacionCruda) {
        inconsistencias.push(`Fila ${filaNum}: sin "identificacion", se omite.`);
        return;
      }
      const nombre = limpiar(fila.Nombre_Agente);
      if (!nombre) {
        inconsistencias.push(`Fila ${filaNum} (identificacion ${identificacionCruda}): sin "Nombre_Agente", se omite.`);
        return;
      }
      const estadoLaboral = parseEstadoLaboral(fila.Estado);
      if (!estadoLaboral) {
        inconsistencias.push(
          `Fila ${filaNum} (identificacion ${identificacionCruda}): valor de "Estado" no reconocido ("${limpiar(fila.Estado)}"), se omite.`,
        );
        return;
      }

      const clave = normalizarIdentificacion(identificacionCruda);
      if (vistasEnArchivo.has(clave)) {
        inconsistencias.push(`Identificacion ${identificacionCruda} aparece más de una vez en el archivo; se usa la última fila.`);
      }
      vistasEnArchivo.add(clave);

      registros.push({
        identificacion: identificacionCruda,
        nombre,
        campana: limpiarONull(fila.campana),
        estadoLaboral,
        winuser: limpiarONull(fila.Winuser),
        idEmployeeRequest: limpiarONull(fila.IdEmployee_Request),
        sede: limpiarONull(fila.sede),
        ciudad: limpiarONull(fila.ciudad),
        fechaContratacion: parseFechaCubo(fila.Fecha_de_contratación),
      });
    });

    // Últimas filas ganan si la identificacion se repite dentro del mismo archivo.
    const porIdentificacion = new Map<string, EmpleadoCubo>();
    for (const r of registros) porIdentificacion.set(normalizarIdentificacion(r.identificacion), r);

    const existentes = await this.prisma.empleado.findMany({
      select: { id: true, identificacion: true, nombre: true, cargo: true, idArea: true, estadoLaboral: true, winuser: true, idEmployeeRequest: true, sede: true, ciudad: true, fechaContratacion: true },
    });
    const existentesPorClave = new Map(existentes.map((e) => [normalizarIdentificacion(e.identificacion), e]));

    const areaCache = new Map<string, number>();
    const aCrear: Prisma.EmpleadoCreateManyInput[] = [];
    const aActualizar: { id: number; data: Prisma.EmpleadoUpdateInput }[] = [];
    let retirados = 0;
    let sinCambios = 0;

    for (const [clave, r] of porIdentificacion) {
      const idArea = await this.obtenerOCrearArea(r.campana, areaCache);
      const existente = existentesPorClave.get(clave);

      if (!existente) {
        aCrear.push({
          identificacion: r.identificacion,
          nombre: r.nombre,
          idArea: idArea ?? undefined,
          estadoLaboral: r.estadoLaboral,
          fechaDesactivacion: r.estadoLaboral === EstadoLaboral.INACTIVO ? new Date() : null,
          ultimaSincronizacion: new Date(),
          winuser: r.winuser ?? undefined,
          idEmployeeRequest: r.idEmployeeRequest ?? undefined,
          sede: r.sede ?? undefined,
          ciudad: r.ciudad ?? undefined,
          fechaContratacion: r.fechaContratacion ?? undefined,
        });
        if (r.estadoLaboral === EstadoLaboral.INACTIVO) retirados++;
        continue;
      }

      const pasaAInactivo = existente.estadoLaboral !== EstadoLaboral.INACTIVO && r.estadoLaboral === EstadoLaboral.INACTIVO;
      const huboCambio =
        existente.nombre !== r.nombre ||
        existente.idArea !== (idArea ?? null) ||
        existente.estadoLaboral !== r.estadoLaboral ||
        (existente.winuser ?? null) !== r.winuser ||
        (existente.idEmployeeRequest ?? null) !== r.idEmployeeRequest ||
        (existente.sede ?? null) !== r.sede ||
        (existente.ciudad ?? null) !== r.ciudad ||
        (existente.fechaContratacion?.getTime() ?? null) !== (r.fechaContratacion?.getTime() ?? null);

      if (!huboCambio) {
        sinCambios++;
        continue;
      }

      aActualizar.push({
        id: existente.id,
        data: {
          nombre: r.nombre,
          area: idArea ? { connect: { id: idArea } } : undefined,
          estadoLaboral: r.estadoLaboral,
          ...(pasaAInactivo ? { fechaDesactivacion: new Date() } : {}),
          ultimaSincronizacion: new Date(),
          winuser: r.winuser,
          idEmployeeRequest: r.idEmployeeRequest,
          sede: r.sede,
          ciudad: r.ciudad,
          fechaContratacion: r.fechaContratacion,
        },
      });
      if (pasaAInactivo) retirados++;
    }

    for (let i = 0; i < aCrear.length; i += 2000) {
      await this.prisma.empleado.createMany({ data: aCrear.slice(i, i + 2000), skipDuplicates: true });
    }

    const TAMANO_LOTE = 25;
    for (let i = 0; i < aActualizar.length; i += TAMANO_LOTE) {
      const lote = aActualizar.slice(i, i + TAMANO_LOTE);
      await Promise.all(lote.map((u) => this.prisma.empleado.update({ where: { id: u.id }, data: u.data })));
    }

    const resumen: ResumenSincronizacionCubo = {
      archivo: filePath,
      totalFilas: filas.length,
      nuevos: aCrear.length,
      actualizados: aActualizar.length,
      retirados,
      sinCambios,
      inconsistencias: inconsistencias.slice(0, 200),
      detectadosParaAprobacion: 0,
      detallesDeteccion: [],
    };

    this.logger.log(
      `Cubo sincronizado: ${resumen.nuevos} nuevos, ${resumen.actualizados} actualizados (${resumen.retirados} retiros detectados), ${resumen.sinCambios} sin cambios, ${inconsistencias.length} inconsistencias.`,
    );

    const detectados = await this.empleadosService.detectarContratacionesTemporales();
    resumen.detectadosParaAprobacion = detectados.length;
    resumen.detallesDeteccion = detectados;

    return resumen;
  }
}
