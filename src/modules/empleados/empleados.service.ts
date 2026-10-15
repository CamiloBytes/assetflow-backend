import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EstadoAsignacion, EstadoLaboral, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import { CreateEmpleadoDto } from './dto/create-empleado.dto';
import { EmployeeSearchDto } from './dto/employee-search.dto';

export interface ResultadoDeteccionContratacion {
  asignacionId: number;
  identificacion: string;
  nombre: string;
  idEmpleadoReal: number;
}

@Injectable()
export class EmpleadosService {
  private readonly logger = new Logger(EmpleadosService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Alta manual: útil hoy mientras se define la conexión real al cubo de RRHH.
  // Cuando el cubo esté conectado, esto convive con ExcelEmpleadosService (upsert por identificación).
  async create(dto: CreateEmpleadoDto) {
    return this.prisma.empleado.create({
      data: {
        identificacion: dto.identificacion,
        nombre: dto.nombre,
        idArea: dto.idArea,
        cargo: dto.cargo,
        estadoLaboral: dto.estadoLaboral ?? EstadoLaboral.ACTIVO,
      },
    });
  }

  /**
   * Crea un registro de empleado temporal (no es empleado real del cubo RRHH).
   * Se usa cuando se asigna una diadema a una persona que aún no está formalmente contratada.
   */
  async crearEmpleadoTemporal(identificacion: string, nombre: string) {
    const existente = await this.prisma.empleado.findUnique({
      where: { identificacion },
    });
    if (existente) return existente;

    return this.prisma.empleado.create({
      data: {
        identificacion,
        nombre,
        estadoLaboral: EstadoLaboral.INACTIVO,
        esTemporal: true,
      },
    });
  }

  async buscar(dto: EmployeeSearchDto) {
    const page = dto.page ?? 1;
    const limit = Math.min(dto.limit ?? 10, 50);
    const skip = (page - 1) * limit;

    const where: Prisma.EmpleadoWhereInput = {
      ...(dto.q
        ? {
            OR: [
              { nombre: { contains: dto.q, mode: 'insensitive' } },
              { identificacion: { contains: dto.q, mode: 'insensitive' } },
              { winuser: { contains: dto.q, mode: 'insensitive' } },
              { cargo: { contains: dto.q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(dto.estadoLaboral ? { estadoLaboral: dto.estadoLaboral } : {}),
      // Uso "asignación": excluye empleados que ya tengan un activo sin devolver de esta
      // categoría (misma regla que AsignacionesService.validarExclusividadPorCategoria()).
      ...(dto.idCategoriaActivoDisponible
        ? {
            NOT: {
              asignaciones: {
                some: {
                  fechaDevolucion: null,
                  activo: { idCategoriaActivo: dto.idCategoriaActivoDisponible },
                },
              },
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.empleado.findMany({
        where,
        include: { area: true },
        skip,
        take: limit,
        orderBy: { nombre: 'asc' },
      }),
      this.prisma.empleado.count({ where }),
    ]);

    return {
      items: items.map((e) => ({
        id: e.id,
        identificacion: e.identificacion,
        nombre: e.nombre,
        area: e.area?.nombre ?? null,
        cargo: e.cargo,
        estadoLaboral: e.estadoLaboral,
        sede: e.sede,
        ciudad: e.ciudad,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  findAll(q?: PaginacionQuery) {
    return paginarConsulta(
      q,
      () => this.prisma.empleado.count(),
      (rango) => this.prisma.empleado.findMany({ include: { area: true }, orderBy: { id: 'asc' }, ...rango }),
    );
  }

  async findOne(id: number) {
    const empleado = await this.prisma.empleado.findUnique({
      where: { id },
      include: { area: true, asignaciones: { include: { activo: true } } },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    return empleado;
  }

  /**
   * Vista de control: empleados inactivos que todavía tienen activos asignados.
   * Cubre los campos mínimos pedidos en la propuesta (activo, marca, modelo, estado,
   * fecha de última asignación y días desde la desactivación).
   */
  async findInactivosConActivosPendientes(q?: PaginacionQuery) {
    const where: Prisma.EmpleadoWhereInput = {
      estadoLaboral: EstadoLaboral.INACTIVO,
      asignaciones: { some: { fechaDevolucion: null } },
    };
    const { items: empleados, ...meta } = await paginarConsulta(
      q,
      () => this.prisma.empleado.count({ where }),
      (rango) =>
        this.prisma.empleado.findMany({
      where,
      orderBy: { id: 'asc' },
      ...rango,
      include: {
        area: true,
        asignaciones: {
          where: { fechaDevolucion: null },
          include: { activo: { include: { estado: true, tipoActivo: true } } },
          orderBy: { fechaAsignacion: 'desc' },
        },
      },
        }),
    );

    const items = empleados.map((empleado) => ({
      id: empleado.id,
      nombre: empleado.nombre,
      identificacion: empleado.identificacion,
      area: empleado.area?.nombre ?? null,
      cargo: empleado.cargo,
      estadoLaboral: empleado.estadoLaboral,
      diasDesdeDesactivacion: empleado.fechaDesactivacion
        ? Math.floor((Date.now() - empleado.fechaDesactivacion.getTime()) / 86_400_000)
        : null,
      activosPendientes: empleado.asignaciones.map((a) => ({
        numeroActivo: a.activo.numeroActivo,
        marca: a.activo.tipoActivo.marca,
        modelo: a.activo.tipoActivo.modelo,
        identificadorPadre: a.activo.tipoActivo.identificadorPadre,
        estadoActual: a.activo.estado.nombreEstado,
        fechaUltimaAsignacion: a.fechaAsignacion,
      })),
    }));
    return { items, ...meta };
  }

  /**
   * Detecta empleados temporales que ahora aparecen como contratados activos en el cubo.
   * Por cada asignación temporal con empleado esTemporal=true, busca si existe un empleado
   * real (esTemporal=false, estadoLaboral=ACTIVO) con la misma identificación.
   * Si lo encuentra → marca la asignación como PENDIENTE_APROBACION y vincula al empleado real.
   */
  async detectarContratacionesTemporales(): Promise<ResultadoDeteccionContratacion[]> {
    const asignacionesTemporales = await this.prisma.asignacion.findMany({
      where: {
        tipoAsignacion: 'TEMPORAL',
        estadoAsignacion: EstadoAsignacion.ASIGNADO,
        empleado: { esTemporal: true },
        fechaDevolucion: null,
      },
      include: { empleado: true, activo: true },
    });

    if (asignacionesTemporales.length === 0) return [];

    const resultados: ResultadoDeteccionContratacion[] = [];

    for (const asignacion of asignacionesTemporales) {
      const identificacionBuscada = asignacion.identificacionPersonaTemporal
        || asignacion.empleado.identificacion;

      const empleadoReal = await this.prisma.empleado.findFirst({
        where: {
          identificacion: identificacionBuscada,
          esTemporal: false,
          estadoLaboral: EstadoLaboral.ACTIVO,
        },
      });

      if (!empleadoReal) continue;

      await this.prisma.asignacion.update({
        where: { id: asignacion.id },
        data: {
          estadoAsignacion: EstadoAsignacion.PENDIENTE_APROBACION,
          fechaDeteccionContratacion: new Date(),
          idEmpleado: empleadoReal.id,
        },
      });

      await this.prisma.historialActivo.create({
        data: {
          idActivo: asignacion.idActivo,
          accion: 'DETECCION_CONTRATACION',
          detalles: {
            idAsignacion: asignacion.id,
            identificacion: identificacionBuscada,
            empleadoTemporal: asignacion.empleado.nombre,
            empleadoReal: empleadoReal.nombre,
            idEmpleadoReal: empleadoReal.id,
          },
        },
      });

      resultados.push({
        asignacionId: asignacion.id,
        identificacion: identificacionBuscada,
        nombre: empleadoReal.nombre,
        idEmpleadoReal: empleadoReal.id,
      });

      this.logger.log(
        `Detección de contratación: asignación #${asignacion.id} → empleado real #${empleadoReal.id} (${empleadoReal.nombre})`,
      );
    }

    if (resultados.length > 0) {
      this.logger.log(`Detecciones de contratación: ${resultados.length} asignación(es) marcada(s) para aprobación`);
    }

    return resultados;
  }

  /**
   * Lista todas las asignaciones temporales que están pendientes de aprobación
   * (estadoAsignacion = PENDIENTE_APROBACION).
   */
  findAsignacionesTemporalesPendientes(q?: PaginacionQuery) {
    const where = { estadoAsignacion: EstadoAsignacion.PENDIENTE_APROBACION };
    return paginarConsulta(
      q,
      () => this.prisma.asignacion.count({ where }),
      (rango) =>
        this.prisma.asignacion.findMany({
          where,
          include: {
            empleado: { include: { area: true } },
            activo: { include: { estado: true, tipoActivo: true } },
            formador: true,
          },
          orderBy: { fechaDeteccionContratacion: 'asc' },
          ...rango,
        }),
    );
  }
}