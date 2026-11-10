import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EstadoLaboral, Prisma } from '@prisma/client';
import sql from 'mssql';
import { PrismaService } from '../../../prisma/prisma.service';
import { EmpleadosService } from '../empleados.service';
import { OBJETO_SQL_EMPLEADOS_DEFECTO, normalizarObjetoSql } from './objeto-sql.util';
import { EmpleadoFuente, FuenteEmpleadoSqlServer, ResumenSincronizacion } from '../types';

function limpiar(valor: unknown): string {
  return (valor ?? '').toString().trim();
}

function limpiarONull(valor: unknown): string | null {
  const v = limpiar(valor);
  return v ? v : null;
}

// La fuente no tiene una "identificacion" 100% consistente entre fuentes (ceros a la izquierda
// distintos según el sistema de origen); se normaliza SOLO para matchear, nunca para guardar.
function normalizarIdentificacion(valor: string): string {
  const soloDigitos = valor.replace(/\D/g, '');
  const sinCeros = soloDigitos.replace(/^0+/, '');
  return sinCeros || soloDigitos || valor.trim().toUpperCase();
}

// Las fechas de la fuente vienen como texto "M/D/YY". "1/1/80" es un valor centinela de "sin fecha"
// usado por el sistema de origen, no una fecha real.
function parseFechaFuente(valor: unknown): Date | null {
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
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
export class SqlServerEmpleadosService {
  private readonly logger = new Logger(SqlServerEmpleadosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly empleadosService: EmpleadosService,
  ) {}

  private objetoEmpleados(): string {
    return normalizarObjetoSql(this.config.get<string>('RRHH_SQL_OBJETO') ?? OBJETO_SQL_EMPLEADOS_DEFECTO);
  }

  private async leerEmpleadosSqlServer(): Promise<FuenteEmpleadoSqlServer[]> {
    const server = this.config.get<string>('RRHH_SQL_SERVER');
    const database = this.config.get<string>('RRHH_SQL_DATABASE');
    const user = this.config.get<string>('RRHH_SQL_USER');
    const password = this.config.get<string>('RRHH_SQL_PASSWORD');
    if (!server || !database || !user || !password) {
      throw new BadRequestException(
        'Falta configurar RRHH_SQL_SERVER, RRHH_SQL_DATABASE, RRHH_SQL_USER y RRHH_SQL_PASSWORD para leer la base de datos de empleados.',
      );
    }

    const pool = await sql.connect({
      server,
      port: this.config.get<number>('RRHH_SQL_PORT') ?? 1433,
      database,
      user,
      password,
      options: { encrypt: false, trustServerCertificate: true },
      pool: { max: 2, min: 0, idleTimeoutMillis: 30_000 },
    });

    try {
      const resultado = await pool.request().query<FuenteEmpleadoSqlServer>(`
        SELECT
          [Nombre Completo],
          [Identificacion],
          [TipoDocumento],
          [FechaIngreso],
          [FechaRetiro],
          [Estado],
          [Area],
          [Centro Costo],
          [Linea Servicio],
          [Cliente]
        FROM ${this.objetoEmpleados()}
      `);
      return resultado.recordset;
    } finally {
      await pool.close();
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

  private async sincronizarRegistros(
    filas: FuenteEmpleadoSqlServer[],
    origen: string,
    totalFilas: number,
  ): Promise<ResumenSincronizacion> {
    const inconsistencias: string[] = [];
    const registros: EmpleadoFuente[] = [];
    const vistasEnArchivo = new Set<string>();

    filas.forEach((fila, i) => {
      const filaNum = i + 2;
      const identificacionCruda = limpiar(fila.Identificacion);
      if (!identificacionCruda) {
        inconsistencias.push(`Fila ${filaNum}: sin "identificacion", se omite.`);
        return;
      }
      const nombre = limpiar(fila['Nombre Completo']);
      if (!nombre) {
        inconsistencias.push(`Fila ${filaNum} (identificacion ${identificacionCruda}): sin nombre, se omite.`);
        return;
      }
      const estadoLaboral = parseEstadoLaboral(fila.Estado);
      if (!estadoLaboral) {
        inconsistencias.push(`Fila ${filaNum} (identificacion ${identificacionCruda}): estado no reconocido ("${limpiar(fila.Estado)}"), se omite.`);
        return;
      }
      const clave = normalizarIdentificacion(identificacionCruda);
      if (vistasEnArchivo.has(clave)) inconsistencias.push(`Identificacion ${identificacionCruda} aparece más de una vez; se usa la última fila.`);
      vistasEnArchivo.add(clave);
      registros.push({
        identificacion: identificacionCruda,
        nombre,
        tipoDocumento: limpiarONull(fila.TipoDocumento),
        // La campaña es el CLIENTE (CLARO COLOMBIA, SANITAS...). [Area] pasó a ser el departamento
        // (OPERACIONES, TALENTO...) y ya no identifica la campaña.
        campana: limpiarONull(fila.Cliente),
        centroCosto: limpiarONull(fila['Centro Costo']),
        lineaServicio: limpiarONull(fila['Linea Servicio']),
        estadoLaboral,
        fechaRetiro: parseFechaFuente(fila.FechaRetiro),
        fechaContratacion: parseFechaFuente(fila.FechaIngreso),
      });
    });

    // Últimas filas ganan si la identificacion se repite dentro del mismo archivo.
    const porIdentificacion = new Map<string, EmpleadoFuente>();
    for (const r of registros) porIdentificacion.set(normalizarIdentificacion(r.identificacion), r);

    const existentes = await this.prisma.empleado.findMany({
      select: {
        id: true,
        identificacion: true,
        nombre: true,
        tipoDocumento: true,
        idArea: true,
        estadoLaboral: true,
        centroCosto: true,
        lineaServicio: true,
        fechaContratacion: true,
        fechaRetiro: true,
      },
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
          tipoDocumento: r.tipoDocumento ?? undefined,
          idArea: idArea ?? undefined,
          centroCosto: r.centroCosto ?? undefined,
          lineaServicio: r.lineaServicio ?? undefined,
          estadoLaboral: r.estadoLaboral,
          fechaDesactivacion: r.estadoLaboral === EstadoLaboral.INACTIVO ? new Date() : null,
          fechaRetiro: r.fechaRetiro ?? undefined,
          ultimaSincronizacion: new Date(),
          fechaContratacion: r.fechaContratacion ?? undefined,
        });
        if (r.estadoLaboral === EstadoLaboral.INACTIVO) retirados++;
        continue;
      }

      const pasaAInactivo = existente.estadoLaboral !== EstadoLaboral.INACTIVO && r.estadoLaboral === EstadoLaboral.INACTIVO;
      const huboCambio =
        existente.nombre !== r.nombre ||
        (existente.tipoDocumento ?? null) !== r.tipoDocumento ||
        existente.idArea !== (idArea ?? null) ||
        (existente.centroCosto ?? null) !== r.centroCosto ||
        (existente.lineaServicio ?? null) !== r.lineaServicio ||
        existente.estadoLaboral !== r.estadoLaboral ||
        (existente.fechaRetiro?.getTime() ?? null) !== (r.fechaRetiro?.getTime() ?? null) ||
        (existente.fechaContratacion?.getTime() ?? null) !== (r.fechaContratacion?.getTime() ?? null);

      if (!huboCambio) {
        sinCambios++;
        continue;
      }

      aActualizar.push({
        id: existente.id,
        data: {
          nombre: r.nombre,
          tipoDocumento: r.tipoDocumento,
          // Cliente vacío => sin campaña: se desvincula la anterior en vez de conservar una obsoleta.
          area: idArea ? { connect: { id: idArea } } : { disconnect: true },
          centroCosto: r.centroCosto,
          lineaServicio: r.lineaServicio,
          estadoLaboral: r.estadoLaboral,
          ...(pasaAInactivo ? { fechaDesactivacion: r.fechaRetiro ?? new Date() } : {}),
          ultimaSincronizacion: new Date(),
          fechaRetiro: r.fechaRetiro,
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

    const resumen: ResumenSincronizacion = {
      origen,
      totalFilas,
      nuevos: aCrear.length,
      actualizados: aActualizar.length,
      retirados,
      sinCambios,
      inconsistencias: inconsistencias.slice(0, 200),
      detectadosParaAprobacion: 0,
      detallesDeteccion: [],
    };

    this.logger.log(
      `Empleados sincronizados: ${resumen.nuevos} nuevos, ${resumen.actualizados} actualizados (${resumen.retirados} retiros detectados), ${resumen.sinCambios} sin cambios, ${inconsistencias.length} inconsistencias.`,
    );

    const detectados = await this.empleadosService.detectarContratacionesTemporales();
    resumen.detectadosParaAprobacion = detectados.length;
    resumen.detallesDeteccion = detectados;

    return resumen;
  }

  async sincronizarDesdeSqlServer(): Promise<ResumenSincronizacion> {
    const filas = await this.leerEmpleadosSqlServer();
    return this.sincronizarRegistros(
      filas,
      `sqlserver://${this.config.get<string>('RRHH_SQL_SERVER')}/${this.config.get<string>('RRHH_SQL_DATABASE')}/${this.objetoEmpleados()}`,
      filas.length,
    );
  }
}
