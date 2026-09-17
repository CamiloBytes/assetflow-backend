import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoActivo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateActivoDto } from './dto/create-activo.dto';
import { CreateLoteActivosDto } from './dto/create-lote-activos.dto';

@Injectable()
export class ActivosService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(filtros?: { estado?: EstadoActivo; idCategoriaActivo?: number }) {
    const activos = await this.prisma.activo.findMany({
      where: {
        estado: filtros?.estado ? { nombreEstado: filtros.estado } : undefined,
        idCategoriaActivo: filtros?.idCategoriaActivo,
      },
      include: {
        estado: true,
        categoria: true,
        loteCompra: true,
        asignaciones: { where: { fechaDevolucion: null }, include: { empleado: true }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    });

    return activos.map(({ asignaciones, ...activo }) => ({
      ...activo,
      ...this.calcularResponsableYPuesto(activo.categoria.nombreCategoria, asignaciones[0]?.empleado.nombre ?? null),
    }));
  }

  async findOne(id: number) {
    const activo = await this.prisma.activo.findUnique({
      where: { id },
      include: {
        estado: true,
        categoria: true,
        loteCompra: { include: { proveedor: true } },
        asignaciones: {
          include: { empleado: true },
          orderBy: { fechaAsignacion: 'desc' },
        },
        historial: { orderBy: { fechaAccion: 'desc' } },
      },
    });
    if (!activo) throw new NotFoundException('Activo no encontrado');

    const asignacionAbierta = activo.asignaciones.find((a) => a.fechaDevolucion === null);
    return {
      ...activo,
      ...this.calcularResponsableYPuesto(activo.categoria.nombreCategoria, asignacionAbierta?.empleado.nombre ?? null),
    };
  }

  /**
   * Reglas de inventario: quién es responsable de un equipo y si tiene "puesto" depende del
   * TIPO de equipo (categoría), no se rellenan por obligación.
   * - Diademas: solo importa quién la tiene asignada ahora mismo ("Sin asignar" si no hay
   *   nadie); no tienen puesto de trabajo -> siempre "No aplica".
   * - Otras categorías (PC, pantallas, etc.) son de Etapa 2: todavía no existen en el sistema,
   *   así que no se inventa nada -> "No identificado" hasta que se modele esa categoría.
   */
  private calcularResponsableYPuesto(
    nombreCategoria: string,
    nombreEmpleadoAsignado: string | null,
  ): { responsable: string; puesto: string } {
    if (nombreCategoria === 'Diademas') {
      return {
        responsable: nombreEmpleadoAsignado ?? 'Sin asignar',
        puesto: 'No aplica',
      };
    }
    return { responsable: 'No identificado', puesto: 'No identificado' };
  }

  async create(dto: CreateActivoDto, usuarioId: number) {
    const estadoDisponible = await this.getEstadoDisponibleId();

    return this.prisma.$transaction(async (tx) => {
      const activo = await tx.activo.create({
        data: {
          numeroActivo: dto.numeroActivo,
          idCategoriaActivo: dto.idCategoriaActivo,
          idLoteCompra: dto.idLoteCompra,
          marca: dto.marca,
          modelo: dto.modelo,
          serial: dto.serial,
          fechaIngreso: new Date(dto.fechaIngreso),
          valorActivo: dto.valorActivo,
          valorDescuento: dto.valorDescuento,
          idEstado: estadoDisponible,
          especificacionesTecnicas: dto.especificacionesTecnicas as Prisma.InputJsonValue | undefined,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: usuarioId,
          accion: 'INGRESO',
          detalles: { origen: 'individual' },
        },
      });

      return activo;
    });
  }

  /**
   * Ingreso por lote: crea el lote_compra y cada unidad como activo independiente.
   * Es atómico -> si una unidad falla (ej: número de activo duplicado), no se crea nada del lote.
   * Cada unidad queda con trazabilidad propia desde el historial_activos.
   */
  async createLote(dto: CreateLoteActivosDto, usuarioId: number) {
    const estadoDisponible = await this.getEstadoDisponibleId();

    return this.prisma.$transaction(async (tx) => {
      const lote = await tx.loteCompra.create({
        data: {
          idProveedor: dto.idProveedor,
          ordenCompra: dto.ordenCompra,
          numeroFactura: dto.numeroFactura,
          fechaIngreso: new Date(dto.fechaIngreso),
          fechaInicioGarantia: dto.fechaInicioGarantia ? new Date(dto.fechaInicioGarantia) : undefined,
          fechaFinGarantia: dto.fechaFinGarantia ? new Date(dto.fechaFinGarantia) : undefined,
          valorTotal: dto.valorTotal,
        },
      });

      const valorUnitario = dto.valorTotal / dto.unidades.length;

      const activosCreados = [];
      for (const unidad of dto.unidades) {
        const activo = await tx.activo.create({
          data: {
            numeroActivo: unidad.numeroActivo,
            serial: unidad.serial,
            idCategoriaActivo: dto.idCategoriaActivo,
            idLoteCompra: lote.id,
            marca: dto.marca,
            modelo: dto.modelo,
            fechaIngreso: new Date(dto.fechaIngreso),
            valorActivo: valorUnitario,
            idEstado: estadoDisponible,
          },
        });

        await tx.historialActivo.create({
          data: {
            idActivo: activo.id,
            idUsuario: usuarioId,
            accion: 'INGRESO',
            detalles: { origen: 'lote', idLoteCompra: lote.id },
          },
        });

        activosCreados.push(activo);
      }

      return { lote, activos: activosCreados };
    });
  }

  /**
   * Regla de negocio crítica: "Dado de baja" es definitivo e irreversible.
   * El activo nunca se borra ni cambia de estado una vez dado de baja.
   */
  async cambiarEstado(activoId: number, nuevoEstado: EstadoActivo, usuarioId: number, motivo?: string) {
    const activo = await this.prisma.activo.findUnique({
      where: { id: activoId },
      include: { estado: true },
    });
    if (!activo) throw new NotFoundException('Activo no encontrado');

    if (activo.estado.nombreEstado === EstadoActivo.DADO_DE_BAJA) {
      throw new BadRequestException(
        'El activo está dado de baja de forma definitiva y no puede cambiar de estado',
      );
    }

    const estadoDestino = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: nuevoEstado },
    });

    return this.prisma.$transaction(async (tx) => {
      const actualizado = await tx.activo.update({
        where: { id: activoId },
        data: { idEstado: estadoDestino.id },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: activoId,
          idUsuario: usuarioId,
          accion: `CAMBIO_ESTADO_${nuevoEstado}`,
          detalles: { motivo, estadoAnterior: activo.estado.nombreEstado },
        },
      });

      return actualizado;
    });
  }

  private async getEstadoDisponibleId(): Promise<number> {
    const estado = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.DISPONIBLE },
    });
    return estado.id;
  }
}