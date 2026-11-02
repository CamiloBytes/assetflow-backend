import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import * as XLSX from 'xlsx';
import { EstadoActivo } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { resolverRutaExcelConfinada } from '../../../common/utils/ruta-excel.util';
import { exigirSedeActiva } from '../sede-activo.util';
import { validarArchivoXlsx } from '../../../common/utils/validar-xlsx.util';

interface FilaAsignacionExcel {
  numero_activo: string;
  identificacion_empleado: string;
  marca?: string;
  modelo?: string;
  fecha_asignacion: string; // formato ISO o serial de Excel, ver parseFecha
  observaciones?: string;
}

interface FilaDevolucionExcel {
  numero_activo: string;
  fecha_devolucion: string;
  observaciones?: string;
}

/**
 * Carga histórica: lee el Excel actual de la empresa (hoja "Asignaciones" + hoja "Devoluciones")
 * y reconstruye, activo por activo, su historial previo a la puesta en marcha del sistema.
 *
 * Reglas aplicadas:
 * - Si el activo (numero_activo) no existe todavía, se crea en estado DISPONIBLE antes de asignarlo.
 * - Cada asignación histórica se cruza por numero_activo + fecha_asignacion con su devolución (si existe).
 * - Las asignaciones sin devolución dejan el activo en estado ASIGNADO al terminar la carga.
 * - Todo el proceso queda marcado con origenHistorico: true para diferenciarlo de la operación diaria.
 */
@Injectable()
export class ExcelHistoricoActivosService {
  private readonly logger = new Logger(ExcelHistoricoActivosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Raíz contra la que se confina el filePath que envía el cliente. */
  private raizImportaciones(): string {
    return (
      this.config.get<string>('IMPORTES_XLSX_PATH') ?? path.join(process.cwd(), 'uploads', 'importaciones')
    );
  }

  async importar(filePath: string, categoriaActivoId: number, idSede: number) {
    await exigirSedeActiva(this.prisma, idSede);
    // El filePath viene del cuerpo de la petición: se confina a la raíz de importaciones antes
    // de tocar el disco, para que un administrador no pueda elegir el archivo que se lee.
    const rutaConfinada = resolverRutaExcelConfinada(filePath, this.raizImportaciones());
    const contenido = readFileSync(rutaConfinada);
    validarArchivoXlsx(contenido);
    const workbook = XLSX.read(contenido, { type: 'buffer' });

    const hojaAsignaciones = workbook.Sheets['Asignaciones'];
    const hojaDevoluciones = workbook.Sheets['Devoluciones'];
    if (!hojaAsignaciones) {
      throw new NotFoundException('El archivo no contiene una hoja llamada "Asignaciones"');
    }

    const asignaciones = XLSX.utils.sheet_to_json<FilaAsignacionExcel>(hojaAsignaciones);
    const devoluciones = hojaDevoluciones
      ? XLSX.utils.sheet_to_json<FilaDevolucionExcel>(hojaDevoluciones)
      : [];

    // Indexamos devoluciones por número de activo para cruzarlas con su asignación.
    // Si un activo tiene varias asignaciones históricas, se empareja en orden cronológico.
    const devolucionesPorActivo = new Map<string, FilaDevolucionExcel[]>();
    for (const dev of devoluciones) {
      const lista = devolucionesPorActivo.get(dev.numero_activo) ?? [];
      lista.push(dev);
      devolucionesPorActivo.set(dev.numero_activo, lista);
    }

    const estadoDisponible = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.DISPONIBLE },
    });
    const estadoAsignado = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.ASIGNADO },
    });

    let activosCreados = 0;
    let asignacionesCreadas = 0;
    let devolucionesCreadas = 0;
    let empleadosNoEncontrados = 0;

    // Cache de TipoActivo por identificadorPadre normalizado, para no repetir upserts por cada fila.
    const tipoActivoCache = new Map<string, number>();
    const resolverIdTipoActivo = async (marcaCruda: string | undefined, modeloCrudo: string | undefined): Promise<number> => {
      const marca = (marcaCruda ?? 'No especificada').trim() || 'No especificada';
      const modelo = modeloCrudo?.trim() || undefined;
      const identificadorPadre = (modelo ? `${marca}-${modelo}` : marca).toUpperCase();

      const cacheado = tipoActivoCache.get(identificadorPadre);
      if (cacheado) return cacheado;

      const tipoActivo = await this.prisma.tipoActivo.upsert({
        where: { idCategoriaActivo_identificadorPadre: { idCategoriaActivo: categoriaActivoId, identificadorPadre } },
        update: {},
        create: { idCategoriaActivo: categoriaActivoId, identificadorPadre, marca: marca.toUpperCase(), modelo },
      });
      tipoActivoCache.set(identificadorPadre, tipoActivo.id);
      return tipoActivo.id;
    };

    // Agrupamos asignaciones por activo y las ordenamos por fecha para procesarlas en orden.
    const asignacionesPorActivo = new Map<string, FilaAsignacionExcel[]>();
    for (const fila of asignaciones) {
      const lista = asignacionesPorActivo.get(fila.numero_activo) ?? [];
      lista.push(fila);
      asignacionesPorActivo.set(fila.numero_activo, lista);
    }

    for (const [numeroActivo, filasAsignacion] of asignacionesPorActivo) {
      filasAsignacion.sort(
        (a, b) => this.parseFecha(a.fecha_asignacion).getTime() - this.parseFecha(b.fecha_asignacion).getTime(),
      );

      let activo = await this.prisma.activo.findUnique({ where: { numeroActivo } });
      if (!activo) {
        const idTipoActivo = await resolverIdTipoActivo(filasAsignacion[0].marca, filasAsignacion[0].modelo);
        activo = await this.prisma.activo.create({
          data: {
            numeroActivo,
            idCategoriaActivo: categoriaActivoId,
            idSede,
            idTipoActivo,
            fechaIngreso: this.parseFecha(filasAsignacion[0].fecha_asignacion),
            idEstado: estadoDisponible.id,
          },
        });
        activosCreados++;

        await this.prisma.historialActivo.create({
          data: {
            idActivo: activo.id,
            accion: 'INGRESO',
            detalles: { origen: 'carga_historica_excel' },
          },
        });
      }

      const devolucionesDelActivo = [...(devolucionesPorActivo.get(numeroActivo) ?? [])].sort(
        (a, b) => this.parseFecha(a.fecha_devolucion).getTime() - this.parseFecha(b.fecha_devolucion).getTime(),
      );

      for (let i = 0; i < filasAsignacion.length; i++) {
        const filaAsig = filasAsignacion[i];

        const empleado = await this.prisma.empleado.findUnique({
          where: { identificacion: filaAsig.identificacion_empleado },
        });
        if (!empleado) {
          this.logger.warn(
            `Empleado ${filaAsig.identificacion_empleado} no encontrado; se omite la asignación histórica del activo ${numeroActivo}`,
          );
          empleadosNoEncontrados++;
          continue;
        }

        // Empareja la i-ésima asignación con la i-ésima devolución de ese activo, si existe.
        const devolucionCorrespondiente = devolucionesDelActivo[i];

        const asignacion = await this.prisma.asignacion.create({
          data: {
            idActivo: activo.id,
            idEmpleado: empleado.id,
            fechaAsignacion: this.parseFecha(filaAsig.fecha_asignacion),
            fechaDevolucion: devolucionCorrespondiente
              ? this.parseFecha(devolucionCorrespondiente.fecha_devolucion)
              : null,
            observacionesEntrega: filaAsig.observaciones,
            observacionesDevolucion: devolucionCorrespondiente?.observaciones,
            origenHistorico: true,
          },
        });
        asignacionesCreadas++;

        await this.prisma.historialActivo.create({
          data: {
            idActivo: activo.id,
            accion: 'ASIGNACION_HISTORICA',
            detalles: { idAsignacion: asignacion.id, idEmpleado: empleado.id },
          },
        });

        if (devolucionCorrespondiente) {
          devolucionesCreadas++;
          await this.prisma.historialActivo.create({
            data: {
              idActivo: activo.id,
              accion: 'DEVOLUCION_HISTORICA',
              detalles: { idAsignacion: asignacion.id },
            },
          });
        }
      }

      // Si la última asignación del activo no tiene devolución, queda ASIGNADO al día de hoy.
      const ultimaAsignacion = filasAsignacion[filasAsignacion.length - 1];
      const tieneDevolucionFinal = devolucionesDelActivo.length >= filasAsignacion.length;
      if (!tieneDevolucionFinal && ultimaAsignacion) {
        await this.prisma.activo.update({
          where: { id: activo.id },
          data: { idEstado: estadoAsignado.id },
        });
      }
    }

    this.logger.log(
      `Carga histórica finalizada: ${activosCreados} activos creados, ${asignacionesCreadas} asignaciones, ${devolucionesCreadas} devoluciones, ${empleadosNoEncontrados} empleados no encontrados.`,
    );

    return { activosCreados, asignacionesCreadas, devolucionesCreadas, empleadosNoEncontrados };
  }

  // Excel puede guardar fechas como texto ISO o como número serial; cubrimos ambos casos.
  private parseFecha(valor: string | number): Date {
    if (typeof valor === 'number') {
      const fecha = XLSX.SSF.parse_date_code(valor);
      return new Date(fecha.y, fecha.m - 1, fecha.d);
    }
    return new Date(valor);
  }
}
