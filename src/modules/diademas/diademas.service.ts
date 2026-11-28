import { metaPaginaEnIngles, paginarConsulta } from '../../common/pagination/paginacion.util';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoActivo, EstadoSolicitud, Prisma, TipoSolicitud } from '@prisma/client';
import { RolNombre } from '../../common/enums/rol.enum';
import { ROLES_PLACA } from '../asignaciones/devolucion/devolucion.enums';
import { aplicarReplaqueteoEnFila } from '../solicitudes/replaqueteo.util';
import { SolicitudesService } from '../solicitudes/solicitudes.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CATEGORIA_DIADEMA_ID,
  CONFIG_DISPOSITIVO,
  NOMBRES_CATEGORIAS_DISPOSITIVO,
  TipoDispositivo,
  validarPlacaDispositivo,
} from '../../common/constants/categorias-activo.constant';
import { ActivosService } from '../activos/activos.service';
import { DatosLoteExcel, ExcelLoteActivosService } from '../activos/importers/excel-lote.service';
import { loteDeActivo } from '../activos/lote-activo.util';
import { sedeDeActivo } from '../activos/sede-activo.util';
import { CorregirActivoDto } from '../activos/dto/corregir-activo.dto';
import { CreateDiademaDto } from './dto/create-diadema.dto';
import { CreateLoteDiademasDto } from './dto/create-lote-diademas.dto';
import { ReaparicionDiademaDto } from './dto/reaparicion-diadema.dto';

@Injectable()
export class DiademasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activosService: ActivosService,
    private readonly excelLoteService: ExcelLoteActivosService,
    private readonly solicitudesService: SolicitudesService,
  ) {}

  /**
   * Creación de diademas y YubiKey: reutiliza ActivosService.create/createLote, fijando la
   * categoría según `tipoDispositivo` (DIADEMA por defecto) en vez de dejarla elegir al caller.
   * Es la contraparte de que /activos rechace esas categorías (ver activos.controller.ts).
   */
  /** Id de la categoría del dispositivo (se resuelve por nombre; YubiKey la crea la migración). */
  private async idCategoria(tipo: TipoDispositivo): Promise<number> {
    if (tipo === TipoDispositivo.DIADEMA) return CATEGORIA_DIADEMA_ID;
    const { nombreCategoria } = CONFIG_DISPOSITIVO[tipo];
    const categoria = await this.prisma.categoriaActivo.upsert({
      where: { nombreCategoria },
      update: {},
      create: { nombreCategoria },
    });
    return categoria.id;
  }

  private exigirPlacas(tipo: TipoDispositivo, placas: string[]) {
    const errores = placas.map((p) => validarPlacaDispositivo(tipo, p)).filter((e): e is string => e !== null);
    if (errores.length > 0) throw new BadRequestException(errores.length === 1 ? errores[0] : { message: 'Placas con formato inválido.', errores });
  }

  async create(dto: CreateDiademaDto, usuarioId: number) {
    const { tipoDispositivo = TipoDispositivo.DIADEMA, ...resto } = dto;
    this.exigirPlacas(tipoDispositivo, [dto.numeroActivo]);
    return this.activosService.create({ ...resto, idCategoriaActivo: await this.idCategoria(tipoDispositivo) }, usuarioId);
  }

  async createLote(dto: CreateLoteDiademasDto, usuarioId: number) {
    const { tipoDispositivo = TipoDispositivo.DIADEMA, ...resto } = dto;
    this.exigirPlacas(tipoDispositivo, dto.unidades.map((u) => u.numeroActivo));
    return this.activosService.createLote({ ...resto, idCategoriaActivo: await this.idCategoria(tipoDispositivo) }, usuarioId);
  }

  /**
   * Carga masiva de unidades NUEVAS desde un Excel subido por el frontend (multipart).
   * Crea automáticamente el LoteCompra (nombre tipo "LOTE-DIADEMAS-2026-001" o "LOTE-YUBIKEY-...")
   * y cada combinación marca/modelo que traiga el archivo. Todo o nada: ver ExcelLoteActivosService.
   */
  async importarLoteExcel(buffer: Buffer, datos: DatosLoteExcel & { tipoDispositivo?: TipoDispositivo }, usuarioId: number) {
    const { tipoDispositivo = TipoDispositivo.DIADEMA, ...resto } = datos;
    const config = CONFIG_DISPOSITIVO[tipoDispositivo];
    return this.excelLoteService.importar(buffer, resto, await this.idCategoria(tipoDispositivo), usuarioId, {
      validarPlaca: (placa) => validarPlacaDispositivo(tipoDispositivo, placa),
      marcaPorDefecto: config.marcaPorDefecto,
    });
  }

  async corregir(id: number, dto: CorregirActivoDto, usuarioId: number) {
    const activo = await this.prisma.activo.findFirst({
      where: { id, categoria: { nombreCategoria: { in: NOMBRES_CATEGORIAS_DISPOSITIVO } } },
      include: { categoria: true },
    });
    if (!activo) throw new NotFoundException('Activo no encontrado');
    const tipo = this.tipoDeCategoria(activo.categoria.nombreCategoria);
    if (dto.numeroActivo !== undefined) this.exigirPlacas(tipo, [dto.numeroActivo]);
    return this.activosService.corregir(id, dto, usuarioId, { soloCategoria: activo.idCategoriaActivo });
  }

  private tipoDeCategoria(nombreCategoria: string): TipoDispositivo {
    return nombreCategoria === CONFIG_DISPOSITIVO[TipoDispositivo.YUBIKEY].nombreCategoria
      ? TipoDispositivo.YUBIKEY
      : TipoDispositivo.DIADEMA;
  }

  generarPlantillaExcel(): Buffer {
    return this.excelLoteService.generarPlantilla();
  }

  /**
   * Puntos 7/8/17 del ciclo de vida de devoluciones: una diadema que se daba por perdida
   * reaparece físicamente. Dos casos:
   *  - ya DADO_DE_BAJA (baja aprobada);
   *  - EN_REVISION con su BAJA todavía sin decisión final (se cancela esa baja).
   *
   * Si la unidad funciona, necesita placa del área encargada: se abre una Solicitud REPLAQUETEO y,
   * cuando el área la entrega, ADMIN_ACTIVOS_TI la aprueba con la placa (nueva o la misma). Si el
   * propio ADMIN_ACTIVOS_TI ya tiene la placa, puede enviarla aquí y se aprueba en el acto. En
   * ambos casos es la MISMA fila (misma unidad física, conserva su historial): una baja ya
   * aprobada se revierte solo por esta vía. Si no funciona, se confirma la baja y solo se audita.
   */
  async reaparicion(id: number, dto: ReaparicionDiademaDto, usuarioId: number, rolUsuario: RolNombre) {
    const activo = await this.prisma.activo.findFirst({
      where: { id, categoria: { nombreCategoria: { in: NOMBRES_CATEGORIAS_DISPOSITIVO } } },
      include: { estado: true },
    });
    if (!activo) throw new NotFoundException('Diadema o YubiKey no encontrada');

    const estado = activo.estado.nombreEstado;
    const bajaPendiente =
      estado === EstadoActivo.EN_REVISION
        ? await this.prisma.solicitud.findFirst({
            where: {
              idActivo: id,
              tipoSolicitud: TipoSolicitud.BAJA,
              estadoSolicitud: { in: [EstadoSolicitud.PENDIENTE, EstadoSolicitud.APROBADA_NIVEL_1] },
            },
          })
        : null;
    if (estado !== EstadoActivo.DADO_DE_BAJA && !bajaPendiente) {
      throw new BadRequestException(
        'Esta operación es solo para diademas que se daban por perdidas: ya DADO_DE_BAJA, o EN_REVISION con una baja pendiente. ' +
          `Esta unidad está en estado ${estado}.`,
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
        solicitud: null,
        bajasCanceladas: [] as number[],
        descuentosPendientes: [] as number[],
        mensaje: 'Reaparición registrada: la unidad no es funcional, se confirma la baja (sin cambios de estado).',
      };
    }

    const nuevaPlaca = dto.nuevaPlaca?.trim() || null;
    if (nuevaPlaca && !ROLES_PLACA.includes(rolUsuario)) {
      throw new ForbiddenException(
        'Solo ADMIN_ACTIVOS_TI puede registrar una placa. Omite "nuevaPlaca" y se creará la solicitud de replaqueteo.',
      );
    }

    const motivo = `Reaparición de la unidad ${activo.numeroActivo}${dto.motivo ? `: ${dto.motivo}` : ''}`.padEnd(10);

    if (!nuevaPlaca) {
      // Se valida primero (duplicado, estado) para no cancelar la baja si la solicitud no se puede crear.
      const solicitud = await this.solicitudesService.create(
        { idActivo: id, tipoSolicitud: TipoSolicitud.REPLAQUETEO, motivo },
        usuarioId,
      );
      const cancelacion = await this.prisma.$transaction((tx) => this.solicitudesService.cancelarBajasPorReaparicion(tx, id, usuarioId));
      await this.registrarReaparicion(this.prisma, activo.id, usuarioId, { idSolicitud: solicitud.id, ...cancelacion });
      return {
        activo,
        solicitud,
        ...cancelacion,
        mensaje: 'Reaparición registrada: queda pendiente la placa. ADMIN_ACTIVOS_TI la registra al aprobar la solicitud de replaqueteo.',
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const cancelacion = await this.solicitudesService.cancelarBajasPorReaparicion(tx, id, usuarioId);
      const solicitud = await this.solicitudesService.registrarReplaqueteoAprobadoTx(tx, {
        idActivo: id,
        idUsuario: usuarioId,
        placaAnterior: activo.numeroActivo,
        placaNueva: nuevaPlaca,
        motivo,
      });
      await aplicarReplaqueteoEnFila(tx, {
        idActivo: id,
        placaActual: activo.numeroActivo,
        estadoActual: estado as EstadoActivo,
        placa: nuevaPlaca,
        usuarioId,
        idSolicitud: solicitud.id,
        motivo: dto.motivo,
      });
      await this.registrarReaparicion(tx, id, usuarioId, { idSolicitud: solicitud.id, ...cancelacion });
      const actualizado = await tx.activo.findUniqueOrThrow({ where: { id }, include: { estado: true } });
      return { activo: actualizado, solicitud, ...cancelacion, mensaje: 'Reaparición registrada y unidad replaqueteada: queda DISPONIBLE.' };
    });
  }

  private registrarReaparicion(
    cliente: Pick<Prisma.TransactionClient, 'historialActivo'>,
    idActivo: number,
    usuarioId: number,
    detalles: { idSolicitud: number; bajasCanceladas: number[]; descuentosPendientes: number[] },
  ) {
    return cliente.historialActivo.create({
      data: { idActivo, idUsuario: usuarioId, accion: 'REAPARICION', detalles },
    });
  }

  async findAll(filtros?: {
    tipoDispositivo?: TipoDispositivo;
    estado?: EstadoActivo;
    idTipoActivo?: number;
    marca?: string;
    modelo?: string;
    q?: string;
    custodio?: string;
    idArea?: number;
    idSede?: number;
    sinSede?: boolean;
    page?: number;
    limit?: number;
  }, scope: Prisma.ActivoWhereInput = {}) {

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
      AND: [scope],
      idCategoriaActivo: await this.idCategoria(filtros?.tipoDispositivo ?? TipoDispositivo.DIADEMA),
      ...(filtros?.estado ? { estado: { nombreEstado: filtros.estado } } : {}),
      ...(filtros?.idTipoActivo ? { idTipoActivo: filtros.idTipoActivo } : {}),
      ...(filtros?.sinSede ? { idSede: null } : filtros?.idSede ? { idSede: filtros.idSede } : {}),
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
      // Si además se filtra por campaña (`idArea`), ambas condiciones van sobre la MISMA asignación abierta.
      ...(filtros?.custodio || filtros?.idArea
        ? {
            asignaciones: {
              some: {
                fechaDevolucion: null,
                empleado: {
                  ...(filtros.idArea ? { idArea: filtros.idArea } : {}),
                  ...(filtros.custodio
                    ? {
                        OR: [
                          { nombre: { contains: filtros.custodio, mode: 'insensitive' as const } },
                          { identificacion: { contains: filtros.custodio, mode: 'insensitive' as const } },
                        ],
                      }
                    : {}),
                },
              },
            },
          }
        : {}),
    };

    const pagina = await paginarConsulta(
      { pagina: filtros?.page, limite: filtros?.limit },
      () => this.prisma.activo.count({ where }),
      (rango) => this.prisma.activo.findMany({
        where,
        include: {
          estado: true,
          tipoActivo: true,
          sede: true,
          loteCompra: { include: { proveedor: true } },
          // La asignación abierta (si existe) es el custodio ACTUAL. Un activo solo puede tener
          // una asignación abierta a la vez (lo garantiza asignar()/devolver()), pero se toma
          // la más reciente por si acaso — nunca un registro histórico ya devuelto.
          asignaciones: { where: { fechaDevolucion: null }, include: { empleado: { include: { area: true } } }, orderBy: { fechaAsignacion: 'desc' }, take: 1 },
        },
        ...rango,
        orderBy: { numeroActivo: 'asc' },
      }),
    );
    const items = pagina.items;

    return {
      items: items.map((a) => ({
        id: a.id,
        numeroActivo: a.numeroActivo,
        serial: a.serial,
        marca: a.tipoActivo.marca,
        modelo: a.tipoActivo.modelo,
        identificadorPadre: a.tipoActivo.identificadorPadre,
        estado: a.estado.nombreEstado,
        sede: sedeDeActivo(a.sede),
        lote: loteDeActivo(a.loteCompra),
        custodio: a.asignaciones[0]
          ? {
              id: a.asignaciones[0].empleado.id,
              nombre: a.asignaciones[0].empleado.nombre,
              area: a.asignaciones[0].empleado.area ? { id: a.asignaciones[0].empleado.area.id, nombre: a.asignaciones[0].empleado.area.nombre } : null,
            }
          : null,
        valorActivo: a.valorActivo,
        fechaIngreso: a.fechaIngreso,
      })),
      pagination: metaPaginaEnIngles(pagina),
    };
  }

  async findOne(id: number, scope?: Prisma.ActivoWhereInput) {
    const activo = await this.prisma.activo.findFirst({
      where: { id, ...(scope ? { AND: [scope] } : {}), categoria: { nombreCategoria: { in: NOMBRES_CATEGORIAS_DISPOSITIVO } } },
      include: {
        estado: true,
        tipoActivo: true,
        sede: true,
        loteCompra: { include: { proveedor: true } },
        asignaciones: {
          where: { fechaDevolucion: null },
          include: { empleado: true },
        },
      },
    });
    if (!activo) throw new NotFoundException('Diadema o YubiKey no encontrada');
    return {
      id: activo.id,
      numeroActivo: activo.numeroActivo,
      serial: activo.serial,
      marca: activo.tipoActivo.marca,
      modelo: activo.tipoActivo.modelo,
      identificadorPadre: activo.tipoActivo.identificadorPadre,
      estado: activo.estado.nombreEstado,
      sede: sedeDeActivo(activo.sede),
      lote: loteDeActivo(activo.loteCompra),
      custodio: activo.asignaciones[0] ? { id: activo.asignaciones[0].empleado.id, nombre: activo.asignaciones[0].empleado.nombre } : null,
      valorActivo: activo.valorActivo,
      fechaIngreso: activo.fechaIngreso,
      asignacionActual: activo.asignaciones[0] ?? null,
    };
  }

  async findDisponibles(q?: string, page = 1, limit = 10, idSede?: number, tipoDispositivo = TipoDispositivo.DIADEMA, idUsuario?: number, scope: Prisma.ActivoWhereInput = {}) {
    const where: Prisma.ActivoWhereInput = {
      AND: [scope],
      idCategoriaActivo: await this.idCategoria(tipoDispositivo),
      estado: { nombreEstado: EstadoActivo.DISPONIBLE },
      ...(idSede ? { idSede } : {}),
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

    const pagina = await paginarConsulta(
      { pagina: page, limite: limit },
      () => this.prisma.activo.count({ where }),
      (rango) => this.prisma.activo.findMany({
        where,
        include: { tipoActivo: true, sede: true, reserva: { include: { usuario: { select: { id: true, nombre: true, email: true } } } } },
        ...rango,
        orderBy: { numeroActivo: 'asc' },
      }),
      10,
      Number.MAX_SAFE_INTEGER,
    );
    const items = pagina.items;

    const ahora = new Date();
    return {
      items: items.map((a) => {
        // Reserva vigente = bloqueo temporal por alguien que está asignando esta unidad.
        const vigente = a.reserva && a.reserva.expiraEn > ahora ? a.reserva : null;
        return {
          id: a.id,
          numeroActivo: a.numeroActivo,
          serial: a.serial,
          marca: a.tipoActivo.marca,
          modelo: a.tipoActivo.modelo,
          valorActivo: a.valorActivo,
          sede: sedeDeActivo(a.sede),
          // bloqueada = la tiene OTRO usuario (no seleccionable); reservadaPorMi = la tengo yo.
          bloqueada: !!vigente && vigente.idUsuario !== idUsuario,
          reservadaPorMi: !!vigente && vigente.idUsuario === idUsuario,
          reserva: vigente
            ? { reservadoPor: vigente.usuario.nombre ?? vigente.usuario.email, expiraEn: vigente.expiraEn }
            : null,
        };
      }),
      pagination: metaPaginaEnIngles(pagina),
    };
  }

  async estadisticas(tipoDispositivo = TipoDispositivo.DIADEMA, scope: Prisma.ActivoWhereInput = {}) {
    const idCategoriaActivo = await this.idCategoria(tipoDispositivo);
    const [total, disponibles, asignados, enGarantia, dadosDeBaja, valorTotal, reservadosTraslado, enTransito] = await Promise.all([
      this.prisma.activo.count({ where: { AND: [scope], idCategoriaActivo } }),
      this.prisma.activo.count({ where: { AND: [scope], idCategoriaActivo, estado: { nombreEstado: EstadoActivo.DISPONIBLE } } }),
      this.prisma.activo.count({ where: { AND: [scope], idCategoriaActivo, estado: { nombreEstado: EstadoActivo.ASIGNADO } } }),
      this.prisma.activo.count({ where: { AND: [scope], idCategoriaActivo, estado: { nombreEstado: EstadoActivo.EN_GARANTIA } } }),
      this.prisma.activo.count({ where: { AND: [scope], idCategoriaActivo, estado: { nombreEstado: EstadoActivo.DADO_DE_BAJA } } }),
      this.prisma.activo.aggregate({ where: { AND: [scope], idCategoriaActivo }, _sum: { valorActivo: true } }),
      this.prisma.activo.count({ where: { AND: [scope], idCategoriaActivo, estado: { nombreEstado: EstadoActivo.RESERVADO_TRASLADO } } }),
      this.prisma.activo.count({ where: { AND: [scope], idCategoriaActivo, estado: { nombreEstado: EstadoActivo.EN_TRANSITO } } }),
    ]);

    return {
      total,
      reservadosTraslado,
      enTransito,
      disponibles,
      asignados,
      enGarantia,
      dadosDeBaja,
      valorTotal: Number(valorTotal._sum.valorActivo ?? 0),
    };
  }
}
