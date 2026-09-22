import { Injectable, NotFoundException } from '@nestjs/common';
import { EstadoLaboral, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateEmpleadoDto } from './dto/create-empleado.dto';
import { EmployeeSearchDto } from './dto/employee-search.dto';

@Injectable()
export class EmpleadosService {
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

  async findAll() {
    return this.prisma.empleado.findMany({ include: { area: true } });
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
  async findInactivosConActivosPendientes() {
    const empleados = await this.prisma.empleado.findMany({
      where: {
        estadoLaboral: EstadoLaboral.INACTIVO,
        asignaciones: { some: { fechaDevolucion: null } },
      },
      include: {
        area: true,
        asignaciones: {
          where: { fechaDevolucion: null },
          include: { activo: { include: { estado: true, tipoActivo: true } } },
          orderBy: { fechaAsignacion: 'desc' },
        },
      },
    });

    return empleados.map((empleado) => ({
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
  }
}