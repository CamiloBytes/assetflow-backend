import { exigirSinTraslado } from '../permisos/inventario-acceso.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoActivo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CATEGORIA_DIADEMA_ID, NOMBRES_CATEGORIAS_DISPOSITIVO } from '../../common/constants/categorias-activo.constant';
import { CorregirActivoDto } from './dto/corregir-activo.dto';
import { CreateActivoDto } from './dto/create-activo.dto';
import { CreateLoteActivosDto } from './dto/create-lote-activos.dto';
import { AvailableAssetsDto } from './dto/available-assets.dto';
import { exigirSedeActiva, sedeDeActivo } from './sede-activo.util';

export interface FiltrosActivo {
  estado?: EstadoActivo;
  idCategoriaActivo?: number;
  idTipoActivo?: number;
  identificadorPadre?: string;
  marca?: string;
  modelo?: string;
  idLoteCompra?: number;
  idLoteCarga?: number;
  idSede?: number;
  /** true = solo activos que todavía no tienen sede (para completarlos). */
  sinSede?: boolean;
  // Búsqueda libre: numeroActivo, serial, identificadorPadre, marca o modelo (todo "contains",
  // sin distinguir mayúsculas) — permite que "LOGI" encuentre "LOGITECH"/"LOGITECH-H390" y que
  // "DIA-000002" encuentre esa unidad puntual, con el mismo parámetro.
  q?: string;
}

@Injectable()
export class ActivosService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Diademas tiene su propio módulo dedicado (`/dispositivos`, lectura y escritura desde esta misma
   * iteración). `/activos` queda reservado para las categorías de Etapa 2 (PC, Pantallas, etc.),
   * así que excluye Diademas por defecto y rechaza que se pida explícitamente — evita que el
   * mismo inventario aparezca duplicado en dos endpoints con forma distinta.
   */
  private construirWhere(filtros?: FiltrosActivo): Prisma.ActivoWhereInput {
    if (filtros?.idCategoriaActivo === CATEGORIA_DIADEMA_ID) {
      throw new BadRequestException('Las diademas se consultan desde /dispositivos, no desde /activos.');
    }

    return {
      estado: filtros?.estado ? { nombreEstado: filtros.estado } : undefined,
      idCategoriaActivo: filtros?.idCategoriaActivo,
      categoria: { nombreCategoria: { notIn: NOMBRES_CATEGORIAS_DISPOSITIVO } },
      idTipoActivo: filtros?.idTipoActivo,
      idLoteCompra: filtros?.idLoteCompra,
      idLoteCarga: filtros?.idLoteCarga,
      idSede: filtros?.sinSede ? null : filtros?.idSede,
      tipoActivo:
        filtros?.identificadorPadre || filtros?.marca || filtros?.modelo
          ? {
              identificadorPadre: filtros?.identificadorPadre ? { equals: filtros.identificadorPadre, mode: 'insensitive' } : undefined,
              marca: filtros?.marca ? { contains: filtros.marca, mode: 'insensitive' } : undefined,
              modelo: filtros?.modelo ? { contains: filtros.modelo, mode: 'insensitive' } : undefined,
            }
          : undefined,
      ...(filtros?.q
        ? {
            OR: [
              { numeroActivo: { contains: filtros.q, mode: 'insensitive' } },
              { serial: { contains: filtros.q, mode: 'insensitive' } },
              { tipoActivo: { identificadorPadre: { contains: filtros.q, mode: 'insensitive' } } },
              { tipoActivo: { marca: { contains: filtros.q, mode: 'insensitive' } } },
              { tipoActivo: { modelo: { contains: filtros.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
  }

  async findAll(filtros?: FiltrosActivo, paginacion: { page?: number; limit?: number } = {}, scope: Prisma.ActivoWhereInput = {}) {
    const page = Math.max(paginacion.page ?? 1, 1);
    const limit = Math.min(Math.max(paginacion.limit ?? 10, 1), 100);
    const where: Prisma.ActivoWhereInput = { AND: [this.construirWhere(filtros), scope] };

    const [activos, total] = await Promise.all([
      this.prisma.activo.findMany({
        where,
        include: {
          estado: true,
          categoria: true,
          tipoActivo: true,
          loteCompra: true,
          loteCarga: true,
          sede: true,
          asignaciones: { where: { fechaDevolucion: null }, include: { empleado: true }, take: 1 },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.activo.count({ where }),
    ]);

    return {
      items: activos.map(({ asignaciones, ...activo }) => ({
        ...activo,
        sede: sedeDeActivo(activo.sede),
        marca: activo.tipoActivo.marca,
        modelo: activo.tipoActivo.modelo,
        identificadorPadre: activo.tipoActivo.identificadorPadre,
        ...this.calcularResponsableYPuesto(activo.categoria.nombreCategoria, asignaciones[0]?.empleado.nombre ?? null),
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Conteos combinables (puntos 11/12/13 del requerimiento): mismos filtros que findAll, pero
   * agregados en vez de listar cada unidad. agruparPor='estado' (default) da el resumen tipo
   * "Disponibles/Asignadas/...". agruparPor='tipoActivo' da el desglose por identificador padre
   * (útil para ver, dentro de un lote, cuántas unidades hay de cada tipo).
   */
  async estadisticas(filtros: FiltrosActivo, agruparPor: 'estado' | 'tipoActivo' = 'estado', scope: Prisma.ActivoWhereInput = {}) {
    const where: Prisma.ActivoWhereInput = { AND: [this.construirWhere(filtros), scope] };
    const total = await this.prisma.activo.count({ where });

    if (agruparPor === 'tipoActivo') {
      const grupos = await this.prisma.activo.groupBy({ by: ['idTipoActivo'], where, _count: true });
      const tipos = await this.prisma.tipoActivo.findMany({ where: { id: { in: grupos.map((g) => g.idTipoActivo) } } });
      const tiposPorId = new Map(tipos.map((t) => [t.id, t]));
      return {
        total,
        porTipoActivo: grupos.map((g) => ({
          idTipoActivo: g.idTipoActivo,
          identificadorPadre: tiposPorId.get(g.idTipoActivo)?.identificadorPadre ?? null,
          marca: tiposPorId.get(g.idTipoActivo)?.marca ?? null,
          modelo: tiposPorId.get(g.idTipoActivo)?.modelo ?? null,
          cantidad: g._count,
        })),
      };
    }

    const grupos = await this.prisma.activo.groupBy({ by: ['idEstado'], where, _count: true });
    const estados = await this.prisma.estado.findMany();
    const nombrePorId = new Map(estados.map((e) => [e.id, e.nombreEstado]));

    const assigned = grupos.find((g) => nombrePorId.get(g.idEstado) === EstadoActivo.ASIGNADO)?._count ?? 0;
    const available = grupos.find((g) => nombrePorId.get(g.idEstado) === EstadoActivo.DISPONIBLE)?._count ?? 0;
    const rma = grupos.find((g) => nombrePorId.get(g.idEstado) === EstadoActivo.EN_GARANTIA)?._count ?? 0;

    return {
      total,
      reservadosTraslado: grupos.find(g => nombrePorId.get(g.idEstado) === EstadoActivo.RESERVADO_TRASLADO)?._count ?? 0,
      enTransito: grupos.find(g => nombrePorId.get(g.idEstado) === EstadoActivo.EN_TRANSITO)?._count ?? 0,
      assigned,
      available,
      assignedRatio: total > 0 ? Math.round((assigned / total) * 1000) / 10 : 0,
      availableRatio: total > 0 ? Math.round((available / total) * 1000) / 10 : 0,
      rma,
      totalInventoryValue: null,
      inventoryValueAvailable: false,
    };
  }

  /** Diademas y YubiKey tienen puerta de entrada propia (`/dispositivos`); `/activos` las rechaza. */
  async rechazarSiEsDispositivo(idCategoriaActivo: number, endpointSugerido: string): Promise<void> {
    const categoria = await this.prisma.categoriaActivo.findUnique({ where: { id: idCategoriaActivo } });
    if (idCategoriaActivo === CATEGORIA_DIADEMA_ID || (categoria && NOMBRES_CATEGORIAS_DISPOSITIVO.includes(categoria.nombreCategoria))) {
      throw new BadRequestException(`Las diademas y YubiKey se gestionan desde ${endpointSugerido}, no desde /activos.`);
    }
  }

  async findOne(id: number, scope?: Prisma.ActivoWhereInput) {
    const activo = await this.prisma.activo.findUnique({
      where: { id, ...(scope ? { AND: [scope] } : {}) },
      include: {
        estado: true,
        categoria: true,
        tipoActivo: true,
        loteCompra: { include: { proveedor: true } },
        loteCarga: true,
        sede: true,
        asignaciones: {
          include: { empleado: true },
          orderBy: { fechaAsignacion: 'desc' },
        },
        historial: { orderBy: { fechaAccion: 'desc' } },
      },
    });
    if (!activo) throw new NotFoundException('Activo no encontrado');
    if (NOMBRES_CATEGORIAS_DISPOSITIVO.includes(activo.categoria.nombreCategoria)) {
      throw new NotFoundException('Las diademas y YubiKey se consultan desde /dispositivos/:id, no desde /activos/:id.');
    }

    const asignacionAbierta = activo.asignaciones.find((a) => a.fechaDevolucion === null);
    return {
      ...activo,
      sede: sedeDeActivo(activo.sede),
      marca: activo.tipoActivo.marca,
      modelo: activo.tipoActivo.modelo,
      identificadorPadre: activo.tipoActivo.identificadorPadre,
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
    if (NOMBRES_CATEGORIAS_DISPOSITIVO.includes(nombreCategoria)) {
      return {
        responsable: nombreEmpleadoAsignado ?? 'Sin asignar',
        puesto: 'No aplica',
      };
    }
    return { responsable: 'No identificado', puesto: 'No identificado' };
  }

  /** Valida que el tipo de activo exista y pertenezca a la categoría indicada. */
  private async resolverTipoActivo(idTipoActivo: number, idCategoriaActivo: number) {
    const tipoActivo = await this.prisma.tipoActivo.findUnique({ where: { id: idTipoActivo } });
    if (!tipoActivo) throw new BadRequestException(`No existe el tipo de activo (idTipoActivo=${idTipoActivo}).`);
    if (tipoActivo.idCategoriaActivo !== idCategoriaActivo) {
      throw new BadRequestException(
        `El tipo de activo "${tipoActivo.identificadorPadre}" pertenece a otra categoría (idCategoriaActivo=${tipoActivo.idCategoriaActivo}), no a ${idCategoriaActivo}.`,
      );
    }
    return tipoActivo;
  }

  /**
   * numeroActivo ya es @unique en BD (Postgres rechazaría el duplicado de todas formas), pero
   * sin este chequeo previo el error llega como un P2002 crudo -> 500. Esto incluye, a
   * propósito, placas de activos ya DADO_DE_BAJA: esa fila nunca se borra ni se renombra (ver
   * ciclo de vida de devoluciones/replaqueteo), así que su sola existencia ya impide reutilizar
   * la placa — aquí solo se traduce ese choque a un 400 legible.
   */
  private async validarPlacaDisponible(numeroActivo: string) {
    const existente = await this.prisma.activo.findUnique({ where: { numeroActivo } });
    if (existente) {
      throw new BadRequestException(`La placa "${numeroActivo}" ya está en uso (activo #${existente.id}).`);
    }
  }

  /**
   * El serial también es @unique (y es con lo que se identifica una unidad sin placa): sin este
   * chequeo previo, repetirlo llega como un P2002 crudo -> 500. Se compara sin distinguir
   * mayúsculas, igual que la verificación de una devolución sin placa.
   */
  private async validarSerialDisponible(serial?: string | null) {
    const valor = serial?.trim();
    if (!valor) return;
    const existente = await this.prisma.activo.findFirst({ where: { serial: { equals: valor, mode: 'insensitive' } } });
    if (existente) {
      throw new BadRequestException(`El serial "${valor}" ya está registrado en otro activo (${existente.numeroActivo}).`);
    }
  }

  async create(dto: CreateActivoDto, usuarioId: number) {
    const estadoDisponible = await this.getEstadoDisponibleId();
    await this.resolverTipoActivo(dto.idTipoActivo, dto.idCategoriaActivo);
    await this.validarPlacaDisponible(dto.numeroActivo);
    await this.validarSerialDisponible(dto.serial);
    await exigirSedeActiva(this.prisma, dto.idSede);

    return this.prisma.$transaction(async (tx) => {
      const activo = await tx.activo.create({
        data: {
          numeroActivo: dto.numeroActivo,
          idSede: dto.idSede,
          idCategoriaActivo: dto.idCategoriaActivo,
          idLoteCompra: dto.idLoteCompra,
          idTipoActivo: dto.idTipoActivo,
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
          detalles: { origen: 'individual', idSede: dto.idSede },
        },
      });

      return activo;
    });
  }

  /**
   * Corrige placa, serial y/o valor de un activo (errores de digitación), y completa la sede de los
   * activos que aún no tienen una. No cambia estado,
   * tipo ni categoría. `alcance` evita que /activos toque diademas y /dispositivos toque otras
   * categorías (mismo reparto que el alta). Un activo DADO_DE_BAJA no se toca: su fila es
   * definitiva y la placa/serial identifican la unidad en el replaqueteo y las auditorías.
   * Cada corrección deja en el historial el valor anterior y el nuevo.
   */
  async corregir(
    id: number,
    dto: CorregirActivoDto,
    usuarioId: number,
    alcance: { soloCategoria?: number; excluirCategoria?: number; excluirNombresCategoria?: string[] },
  ) {
    if (dto.numeroActivo === undefined && dto.serial === undefined && dto.valorActivo === undefined && dto.idSede === undefined) {
      throw new BadRequestException('Indica al menos un campo a corregir: numeroActivo, serial, valorActivo o idSede.');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const [activo] = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM activos WHERE id = ${id} FOR UPDATE`;
        if (!activo) throw new NotFoundException('Activo no encontrado');

        const actual = await tx.activo.findUniqueOrThrow({ where: { id }, include: { estado: true, categoria: true } });
        exigirSinTraslado(actual.estado.nombreEstado);
        const fueraDeAlcance =
          (alcance.soloCategoria !== undefined && actual.idCategoriaActivo !== alcance.soloCategoria) ||
          (alcance.excluirCategoria !== undefined && actual.idCategoriaActivo === alcance.excluirCategoria) ||
          (alcance.excluirNombresCategoria?.includes(actual.categoria.nombreCategoria) ?? false);
        if (fueraDeAlcance) throw new NotFoundException('Activo no encontrado');

        if (actual.estado.nombreEstado === EstadoActivo.DADO_DE_BAJA) {
          throw new BadRequestException('El activo está dado de baja de forma definitiva y no se puede editar.');
        }

        const cambios: Record<string, { antes: unknown; despues: unknown }> = {};
        const data: Prisma.ActivoUpdateInput = {};

        if (dto.numeroActivo !== undefined && dto.numeroActivo !== actual.numeroActivo) {
          const otro = await tx.activo.findUnique({ where: { numeroActivo: dto.numeroActivo } });
          if (otro) throw new BadRequestException(`La placa "${dto.numeroActivo}" ya está en uso (activo #${otro.id}).`);
          cambios.numeroActivo = { antes: actual.numeroActivo, despues: dto.numeroActivo };
          data.numeroActivo = dto.numeroActivo;
        }

        if (dto.serial !== undefined && dto.serial !== actual.serial) {
          const otro = await tx.activo.findFirst({
            where: { id: { not: id }, serial: { equals: dto.serial, mode: 'insensitive' } },
          });
          if (otro) {
            throw new BadRequestException(`El serial "${dto.serial}" ya está registrado en otro activo (${otro.numeroActivo}).`);
          }
          cambios.serial = { antes: actual.serial, despues: dto.serial };
          data.serial = dto.serial;
        }

        if (dto.valorActivo !== undefined && dto.valorActivo !== (actual.valorActivo === null ? null : Number(actual.valorActivo))) {
          cambios.valorActivo = { antes: actual.valorActivo === null ? null : Number(actual.valorActivo), despues: dto.valorActivo };
          data.valorActivo = dto.valorActivo;
        }

        if (dto.idSede !== undefined && dto.idSede !== actual.idSede) {
          // Cambiar la sede de un activo que ya tiene una es un traslado, y eso no se corrige por aquí.
          if (actual.idSede !== null) {
            throw new BadRequestException('El activo ya tiene sede. Cambiarla es un traslado, no una corrección.');
          }
          await exigirSedeActiva(tx, dto.idSede);
          cambios.idSede = { antes: null, despues: dto.idSede };
          data.sede = { connect: { id: dto.idSede } };
        }

        if (Object.keys(cambios).length === 0) {
          throw new BadRequestException('Los valores enviados ya son los que tiene el activo; no hay nada que corregir.');
        }

        const actualizado = await tx.activo.update({ where: { id }, data });
        await tx.historialActivo.create({
          data: { idActivo: id, idUsuario: usuarioId, accion: 'CORRECCION_DATOS', detalles: { cambios } as Prisma.InputJsonValue },
        });
        return actualizado;
      });
    } catch (error) {
      // Carrera con otra edición/alta que tomó la placa o el serial entre la comprobación y el update.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('La placa o el serial ya están en uso por otro activo.');
      }
      throw error;
    }
  }

  /**
   * Ingreso por lote: crea el lote_compra y cada unidad como activo independiente.
   * Es atómico -> si una unidad falla (ej: número de activo duplicado), no se crea nada del lote.
   * Cada unidad queda con trazabilidad propia desde el historial_activos.
   */
  async createLote(dto: CreateLoteActivosDto, usuarioId: number) {
    const estadoDisponible = await this.getEstadoDisponibleId();
    await this.resolverTipoActivo(dto.idTipoActivo, dto.idCategoriaActivo);
    await exigirSedeActiva(this.prisma, dto.idSede);
    const vistos = new Set<string>();
    for (const unidad of dto.unidades) {
      await this.validarPlacaDisponible(unidad.numeroActivo);
      await this.validarSerialDisponible(unidad.serial);
      const serial = unidad.serial?.trim().toLowerCase();
      if (serial) {
        if (vistos.has(serial)) throw new BadRequestException(`El serial "${unidad.serial}" está repetido dentro del lote.`);
        vistos.add(serial);
      }
    }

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
            idTipoActivo: dto.idTipoActivo,
            idLoteCompra: lote.id,
            idSede: dto.idSede,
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
            detalles: { origen: 'lote', idLoteCompra: lote.id, idSede: dto.idSede },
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
    if (['RESERVADO_TRASLADO', 'EN_TRANSITO'].includes(nuevoEstado)) throw new BadRequestException('Usa el flujo de traslados para ese estado.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM activos WHERE id = ${activoId} FOR UPDATE`;
      const activo = await tx.activo.findUnique({
        where: { id: activoId },
        include: { estado: true },
      });
      if (!activo) throw new NotFoundException('Activo no encontrado');

      exigirSinTraslado(activo.estado.nombreEstado);
      if (activo.estado.nombreEstado === EstadoActivo.DADO_DE_BAJA) {
        throw new BadRequestException(
          'El activo está dado de baja de forma definitiva y no puede cambiar de estado',
        );
      }

      const estadoDestino = await tx.estado.findUniqueOrThrow({
        where: { nombreEstado: nuevoEstado },
      });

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

  async findDisponibles(dto: AvailableAssetsDto, scope: Prisma.ActivoWhereInput = {}) {
    const page = dto.page ?? 1;
    const limit = Math.min(dto.limit ?? 10, 100);
    const skip = (page - 1) * limit;

    const estadoDisponible = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.DISPONIBLE },
    });

    const where: Prisma.ActivoWhereInput = {
      AND: [scope],
      idEstado: estadoDisponible.id,
      // Igual que en construirWhere(): las diademas se eligen desde /dispositivos/disponibles.
      categoria: { nombreCategoria: { notIn: NOMBRES_CATEGORIAS_DISPOSITIVO } },
      ...(dto.idSede ? { idSede: dto.idSede } : {}),
      ...(dto.q
        ? {
            OR: [
              { numeroActivo: { contains: dto.q, mode: 'insensitive' } },
              { serial: { contains: dto.q, mode: 'insensitive' } },
              { tipoActivo: { identificadorPadre: { contains: dto.q, mode: 'insensitive' } } },
              { tipoActivo: { marca: { contains: dto.q, mode: 'insensitive' } } },
              { tipoActivo: { modelo: { contains: dto.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.activo.findMany({
        where,
        include: { tipoActivo: true, sede: true },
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
        sede: sedeDeActivo(a.sede),
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  private async getEstadoDisponibleId(): Promise<number> {
    const estado = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.DISPONIBLE },
    });
    return estado.id;
  }
}
