import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoActivo, EstadoLaboral, TipoAsignacion, TipoMovimiento } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateAsignacionDto } from './dto/create-asignacion.dto';
import { DevolucionDto } from './dto/devolucion.dto';

@Injectable()
export class AsignacionesService {
  constructor(private readonly prisma: PrismaService) {}

  async asignar(dto: CreateAsignacionDto, usuarioId: number) {
    const [activo, empleado] = await Promise.all([
      this.prisma.activo.findUnique({ where: { id: dto.idActivo }, include: { estado: true } }),
      this.prisma.empleado.findUnique({ where: { id: dto.idEmpleado } }),
    ]);

    if (!activo) throw new NotFoundException('Activo no encontrado');
    if (!empleado) throw new NotFoundException('Empleado no encontrado');

    if (activo.estado.nombreEstado !== EstadoActivo.DISPONIBLE) {
      throw new BadRequestException('El activo no está disponible para asignación');
    }

    const tipoAsignacion = dto.tipoAsignacion ?? TipoAsignacion.PERMANENTE;

    // Regla de negocio: un empleado inactivo no puede recibir nuevas asignaciones
    // PERMANENTES. Las TEMPORALES sí se permiten (ej. asesor de campaña hispana
    // aún no contratado formalmente por RRHH); cuando RRHH lo active, la
    // asignación ya creada queda vinculada sin necesidad de recrearla.
    if (empleado.estadoLaboral === EstadoLaboral.INACTIVO && tipoAsignacion !== TipoAsignacion.TEMPORAL) {
      throw new BadRequestException('No se puede asignar un activo a un empleado inactivo');
    }

    const estadoAsignado = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.ASIGNADO },
    });

    return this.prisma.$transaction(async (tx) => {
      const asignacion = await tx.asignacion.create({
        data: {
          idActivo: dto.idActivo,
          idEmpleado: dto.idEmpleado,
          fechaAsignacion: new Date(),
          observacionesEntrega: dto.observacionesEntrega,
          tipoAsignacion,
        },
      });

      await tx.activo.update({
        where: { id: dto.idActivo },
        data: { idEstado: estadoAsignado.id },
      });

      const acta = await tx.acta.create({
        data: {
          idAsignacion: asignacion.id,
          tipoMovimiento: TipoMovimiento.ASIGNACION,
          generadoPorUsuario: usuarioId,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: dto.idActivo,
          idUsuario: usuarioId,
          accion: 'ASIGNACION',
          detalles: { idEmpleado: dto.idEmpleado, idActa: acta.id },
        },
      });

      return {
        success: true,
        message: 'Activo asignado correctamente',
        assignment: {
          id: asignacion.id,
          idActivo: asignacion.idActivo,
          idEmpleado: asignacion.idEmpleado,
          fechaAsignacion: asignacion.fechaAsignacion,
          tipoAsignacion: asignacion.tipoAsignacion,
        },
      };
    });
  }

  async devolver(asignacionId: number, dto: DevolucionDto, usuarioId: number) {
    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
      include: { activo: true },
    });
    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (asignacion.fechaDevolucion) {
      throw new BadRequestException('Esta asignación ya fue devuelta');
    }

    const estadoDisponible = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.DISPONIBLE },
    });

    return this.prisma.$transaction(async (tx) => {
      const asignacionActualizada = await tx.asignacion.update({
        where: { id: asignacionId },
        data: {
          fechaDevolucion: new Date(),
          observacionesDevolucion: dto.observacionesDevolucion,
        },
      });

      await tx.activo.update({
        where: { id: asignacion.idActivo },
        data: { idEstado: estadoDisponible.id },
      });

      const acta = await tx.acta.create({
        data: {
          idAsignacion: asignacionId,
          tipoMovimiento: TipoMovimiento.DEVOLUCION,
          generadoPorUsuario: usuarioId,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: asignacion.idActivo,
          idUsuario: usuarioId,
          accion: 'DEVOLUCION',
          detalles: { idActa: acta.id },
        },
      });

      return { asignacion: asignacionActualizada, acta };
    });
  }

  async findActivasPorEmpleado(idEmpleado: number) {
    const asignaciones = await this.prisma.asignacion.findMany({
      where: { idEmpleado, fechaDevolucion: null },
      include: { activo: { include: { tipoActivo: true } } },
    });

    return asignaciones.map((a) => ({
      ...a,
      activo: {
        ...a.activo,
        marca: a.activo.tipoActivo.marca,
        modelo: a.activo.tipoActivo.modelo,
        identificadorPadre: a.activo.tipoActivo.identificadorPadre,
      },
    }));
  }
}
