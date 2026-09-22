import { Injectable, NotFoundException } from '@nestjs/common';
import { EstadoActivo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CATEGORIA_DIADEMA_ID } from '../../common/constants/categorias-activo.constant';
import { ActivosService } from '../activos/activos.service';
import { ExcelHistoricoActivosService } from '../activos/importers/excel-historico.service';
import { CreateDiademaDto } from './dto/create-diadema.dto';
import { CreateLoteDiademasDto } from './dto/create-lote-diademas.dto';

@Injectable()
export class DiademasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activosService: ActivosService,
    private readonly excelHistoricoService: ExcelHistoricoActivosService,
  ) {}

  /**
   * Creación de diademas: reutiliza ActivosService.create/createLote (misma lógica
   * transaccional + historial que el resto de categorías tendrán en Etapa 2), solo fijando
   * idCategoriaActivo = CATEGORIA_DIADEMA_ID en vez de dejarlo elegir al caller. Es la
   * contraparte de que /activos ahora rechace explícitamente idCategoriaActivo = Diademas
   * (ver activos.controller.ts).
   */
  async create(dto: CreateDiademaDto, usuarioId: number) {
    return this.activosService.create({ ...dto, idCategoriaActivo: CATEGORIA_DIADEMA_ID }, usuarioId);
  }

  async createLote(dto: CreateLoteDiademasDto, usuarioId: number) {
    return this.activosService.createLote({ ...dto, idCategoriaActivo: CATEGORIA_DIADEMA_ID }, usuarioId);
  }

  async importarHistorico(filePath: string) {
    return this.excelHistoricoService.importar(filePath, CATEGORIA_DIADEMA_ID);
  }

  async findAll(filtros?: {
    estado?: EstadoActivo;
    idTipoActivo?: number;
    marca?: string;
    modelo?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const page = filtros?.page ?? 1;
    const limit = Math.min(filtros?.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const where: Prisma.ActivoWhereInput = {
      idCategoriaActivo: CATEGORIA_DIADEMA_ID,
      ...(filtros?.estado ? { estado: { nombreEstado: filtros.estado } } : {}),
      ...(filtros?.idTipoActivo ? { idTipoActivo: filtros.idTipoActivo } : {}),
      ...(filtros?.marca || filtros?.modelo || filtros?.q
        ? {
            tipoActivo: {
              ...(filtros?.marca ? { marca: { contains: filtros.marca, mode: 'insensitive' } } : {}),
              ...(filtros?.modelo ? { modelo: { contains: filtros.modelo, mode: 'insensitive' } } : {}),
              ...(filtros?.q
                ? {
                    OR: [
                      { marca: { contains: filtros.q, mode: 'insensitive' } },
                      { modelo: { contains: filtros.q, mode: 'insensitive' } },
                      { identificadorPadre: { contains: filtros.q, mode: 'insensitive' } },
                    ],
                  }
                : {}),
            },
          }
        : {}),
      ...(filtros?.q
        ? {
            OR: [
              { numeroActivo: { contains: filtros.q, mode: 'insensitive' } },
              { serial: { contains: filtros.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.activo.findMany({
        where,
        include: { estado: true, tipoActivo: true },
        skip,
        take: limit,
        orderBy: { numeroActivo: 'asc' },
      }),
      this.prisma.activo.count({ where }),
    ]);

    return {
      items: items.map((a) => ({
        id: a.id,
        numeroActivo: a.numeroActivo,
        serial: a.serial,
        marca: a.tipoActivo.marca,
        modelo: a.tipoActivo.modelo,
        identificadorPadre: a.tipoActivo.identificadorPadre,
        estado: a.estado.nombreEstado,
        valorActivo: a.valorActivo,
        fechaIngreso: a.fechaIngreso,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: number) {
    const activo = await this.prisma.activo.findFirst({
      where: { id, idCategoriaActivo: CATEGORIA_DIADEMA_ID },
      include: {
        estado: true,
        tipoActivo: true,
        asignaciones: {
          where: { fechaDevolucion: null },
          include: { empleado: true },
        },
      },
    });
    if (!activo) throw new NotFoundException('Diadema no encontrada');
    return {
      id: activo.id,
      numeroActivo: activo.numeroActivo,
      serial: activo.serial,
      marca: activo.tipoActivo.marca,
      modelo: activo.tipoActivo.modelo,
      identificadorPadre: activo.tipoActivo.identificadorPadre,
      estado: activo.estado.nombreEstado,
      valorActivo: activo.valorActivo,
      fechaIngreso: activo.fechaIngreso,
      asignacionActual: activo.asignaciones[0] ?? null,
    };
  }

  async findDisponibles(q?: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const where: Prisma.ActivoWhereInput = {
      idCategoriaActivo: CATEGORIA_DIADEMA_ID,
      estado: { nombreEstado: EstadoActivo.DISPONIBLE },
      ...(q
        ? {
            OR: [
              { numeroActivo: { contains: q, mode: 'insensitive' } },
              { serial: { contains: q, mode: 'insensitive' } },
              { tipoActivo: { marca: { contains: q, mode: 'insensitive' } } },
              { tipoActivo: { modelo: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.activo.findMany({
        where,
        include: { tipoActivo: true },
        skip,
        take: limit,
        orderBy: { numeroActivo: 'asc' },
      }),
      this.prisma.activo.count({ where }),
    ]);

    return {
      items: items.map((a) => ({
        id: a.id,
        numeroActivo: a.numeroActivo,
        serial: a.serial,
        marca: a.tipoActivo.marca,
        modelo: a.tipoActivo.modelo,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async estadisticas() {
    const [total, disponibles, asignados, enGarantia, dadosDeBaja, valorTotal] = await Promise.all([
      this.prisma.activo.count({ where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } }),
      this.prisma.activo.count({ where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, estado: { nombreEstado: EstadoActivo.DISPONIBLE } } }),
      this.prisma.activo.count({ where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, estado: { nombreEstado: EstadoActivo.ASIGNADO } } }),
      this.prisma.activo.count({ where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, estado: { nombreEstado: EstadoActivo.EN_GARANTIA } } }),
      this.prisma.activo.count({ where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, estado: { nombreEstado: EstadoActivo.DADO_DE_BAJA } } }),
      this.prisma.activo.aggregate({ where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID }, _sum: { valorActivo: true } }),
    ]);

    return {
      total,
      disponibles,
      asignados,
      enGarantia,
      dadosDeBaja,
      valorTotal: Number(valorTotal._sum.valorActivo ?? 0),
    };
  }
}
