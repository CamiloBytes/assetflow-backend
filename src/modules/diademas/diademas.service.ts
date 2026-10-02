import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoActivo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CATEGORIA_DIADEMA_ID } from '../../common/constants/categorias-activo.constant';
import { ActivosService } from '../activos/activos.service';
import { ExcelHistoricoActivosService } from '../activos/importers/excel-historico.service';
import { DatosLoteExcel, ExcelLoteActivosService } from '../activos/importers/excel-lote.service';
import { CreateDiademaDto } from './dto/create-diadema.dto';
import { CreateLoteDiademasDto } from './dto/create-lote-diademas.dto';
import { ReaparicionDiademaDto } from './dto/reaparicion-diadema.dto';

@Injectable()
export class DiademasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activosService: ActivosService,
    private readonly excelHistoricoService: ExcelHistoricoActivosService,
    private readonly excelLoteService: ExcelLoteActivosService,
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

  /**
   * Carga masiva de diademas NUEVAS desde un Excel subido por el frontend (multipart).
   * Crea automáticamente el LoteCompra (nombre tipo "LOTE-DIADEMAS-2026-001") y cada
   * combinación marca/modelo que traiga el archivo. Todo o nada: ver ExcelLoteActivosService.
   */
  async importarLoteExcel(buffer: Buffer, datos: DatosLoteExcel, usuarioId: number) {
    return this.excelLoteService.importar(buffer, datos, CATEGORIA_DIADEMA_ID, usuarioId);
  }

  generarPlantillaExcel(): Buffer {
    return this.excelLoteService.generarPlantilla();
  }

  /**
   * Puntos 7/8/17 del ciclo de vida de devoluciones: una diadema ya DADO_DE_BAJA reaparece
   * físicamente. La baja es irreversible (ver activos.service.ts: cambiarEstado()), así que
   * NUNCA se reactiva la fila original: si resulta funcional, se crea una fila NUEVA con placa
   * nueva y se enlaza a la anterior vía ReplaqueteoActivo. La placa vieja nunca se reutiliza
   * porque la fila original sigue existiendo (el @unique de numeroActivo la protege).
   */
  async reaparicion(id: number, dto: ReaparicionDiademaDto, usuarioId: number) {
    const activo = await this.prisma.activo.findFirst({
      where: { id, idCategoriaActivo: CATEGORIA_DIADEMA_ID },
      include: { estado: true },
    });
    if (!activo) throw new NotFoundException('Diadema no encontrada');
    if (activo.estado.nombreEstado !== EstadoActivo.DADO_DE_BAJA) {
      throw new BadRequestException(
        'Esta operación es solo para diademas que ya estaban DADO_DE_BAJA (reaparición posterior). ' +
          `Esta unidad está en estado ${activo.estado.nombreEstado}.`,
      );
    }

    if (!dto.funcional) {
      // Reapareció pero sigue sin servir: se confirma la baja, no cambia nada, solo se audita.
      await this.prisma.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: usuarioId,
          accion: 'REAPARICION_BAJA_CONFIRMADA',
          detalles: { motivo: dto.motivo ?? null },
        },
      });
      return {
        activo,
        replaqueteo: null,
        mensaje: 'Reaparición registrada: la unidad no es funcional, se confirma la baja (sin cambios de estado).',
      };
    }

    const nuevaPlaca = dto.nuevaPlaca!.trim();

    return this.prisma.$transaction(async (tx) => {
      const yaExiste = await tx.activo.findUnique({ where: { numeroActivo: nuevaPlaca } });
      if (yaExiste) {
        throw new BadRequestException(`La placa "${nuevaPlaca}" ya está en uso por otro activo.`);
      }

      const estadoDisponible = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });

      const activoNuevo = await tx.activo.create({
        data: {
          numeroActivo: nuevaPlaca,
          idCategoriaActivo: activo.idCategoriaActivo,
          idTipoActivo: activo.idTipoActivo,
          // serial es @unique: NO se copia del original (seguiría existiendo en la fila vieja).
          // La trazabilidad "misma unidad física" queda en ReplaqueteoActivo, no en serial.
          fechaIngreso: activo.fechaIngreso,
          valorActivo: activo.valorActivo,
          idEstado: estadoDisponible.id,
        },
      });

      const replaqueteo = await tx.replaqueteoActivo.create({
        data: {
          idActivoAnterior: activo.id,
          idActivoNuevo: activoNuevo.id,
          motivo: dto.motivo,
          idUsuario: usuarioId,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: usuarioId,
          accion: 'REPLAQUETEO_ORIGEN',
          detalles: { idActivoNuevo: activoNuevo.id, placaNueva: nuevaPlaca, idReplaqueteo: replaqueteo.id },
        },
      });
      await tx.historialActivo.create({
        data: {
          idActivo: activoNuevo.id,
          idUsuario: usuarioId,
          accion: 'REPLAQUETEO_DESTINO',
          detalles: { idActivoAnterior: activo.id, placaAnterior: activo.numeroActivo, idReplaqueteo: replaqueteo.id },
        },
      });

      return { activo: activoNuevo, replaqueteo };
    });
  }

  async findAll(filtros?: {
    estado?: EstadoActivo;
    idTipoActivo?: number;
    marca?: string;
    modelo?: string;
    q?: string;
    custodio?: string;
    page?: number;
    limit?: number;
  }) {
    const page = filtros?.page ?? 1;
    const limit = Math.min(filtros?.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    // `marca`/`modelo` explícitos narrowean (AND) contra el tipo de activo; `q` es una
    // búsqueda libre que debe dar match si CUALQUIERA de los campos coincide (OR), nunca
    // exigir todos a la vez — antes `q` generaba dos `OR` en ramas separadas del `where`
    // (una para numeroActivo/serial, otra anidada bajo `tipoActivo` para marca/modelo/
    // identificadorPadre), y como ambas ramas son claves del mismo objeto Prisma las
    // combinaba con AND implícito: un texto que solo matcheaba la marca (ej. "LOGI") nunca
    // matcheaba numeroActivo/serial, así que la condición completa siempre daba `false` y
    // toda búsqueda por `q` devolvía `[]`, sin importar el término.
    const condicionesTipoActivo: Prisma.TipoActivoWhereInput = {
      ...(filtros?.marca ? { marca: { contains: filtros.marca, mode: 'insensitive' } } : {}),
      ...(filtros?.modelo ? { modelo: { contains: filtros.modelo, mode: 'insensitive' } } : {}),
    };

    const where: Prisma.ActivoWhereInput = {
      idCategoriaActivo: CATEGORIA_DIADEMA_ID,
      ...(filtros?.estado ? { estado: { nombreEstado: filtros.estado } } : {}),
      ...(filtros?.idTipoActivo ? { idTipoActivo: filtros.idTipoActivo } : {}),
      ...(Object.keys(condicionesTipoActivo).length > 0 ? { tipoActivo: condicionesTipoActivo } : {}),
      ...(filtros?.q
        ? {
            OR: [
              { numeroActivo: { contains: filtros.q, mode: 'insensitive' } },
              { serial: { contains: filtros.q, mode: 'insensitive' } },
              { tipoActivo: { marca: { contains: filtros.q, mode: 'insensitive' } } },
              { tipoActivo: { modelo: { contains: filtros.q, mode: 'insensitive' } } },
              { tipoActivo: { identificadorPadre: { contains: filtros.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
      // Busca por el custodio ACTUAL (asignación abierta), nunca por historial: una diadema que
      // alguna vez tuvo a "Juan Pérez" pero ya la devolvió no debe aparecer al buscar "Juan Pérez".
      ...(filtros?.custodio
        ? {
            asignaciones: {
              some: {
                fechaDevolucion: null,
                empleado: {
                  OR: [
                    { nombre: { contains: filtros.custodio, mode: 'insensitive' } },
                    { identificacion: { contains: filtros.custodio, mode: 'insensitive' } },
                  ],
                },
              },
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.activo.findMany({
        where,
        include: {
          estado: true,
          tipoActivo: true,
          // La asignación abierta (si existe) es el custodio ACTUAL. Un activo solo puede tener
          // una asignación abierta a la vez (lo garantiza asignar()/devolver()), pero se toma
          // la más reciente por si acaso — nunca un registro histórico ya devuelto.
          asignaciones: { where: { fechaDevolucion: null }, include: { empleado: true }, orderBy: { fechaAsignacion: 'desc' }, take: 1 },
        },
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
        custodio: a.asignaciones[0] ? { id: a.asignaciones[0].empleado.id, nombre: a.asignaciones[0].empleado.nombre } : null,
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
      custodio: activo.asignaciones[0] ? { id: activo.asignaciones[0].empleado.id, nombre: activo.asignaciones[0].empleado.nombre } : null,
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
        valorActivo: a.valorActivo,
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
