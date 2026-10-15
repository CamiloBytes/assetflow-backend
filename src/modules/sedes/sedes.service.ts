import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import {
  EstadoChecklistSede,
  Prisma,
  ResultadoItemChecklist,
  TipoItemChecklistSede,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RolNombre } from '../../common/enums/rol.enum';
import { CrearSedeDto } from './dto/crear-sede.dto';
import { CrearChecklistSedeDto, ResolverItemChecklistDto } from './dto/checklist-sede.dto';

/**
 * Sedes (catálogo + aliases) y verificación de inventario físico por sede.
 *
 * Las sedes NO se inventan en cada lectura: el texto libre histórico ("CALLE 77-2", "772",
 * "TOBERÍN") ya está sembrado como alias en la migración, y resolverSede() traduce cualquier
 * variante a la Sede canónica sin tocar los datos originales. `Sede.codigo` es lo que va al acta
 * (ConsecutivoService arma el consecutivo de las actas con la sede que llega en el DTO).
 */
/** "Bogotá " -> "BOGOTA": así se guardan las ciudades de las sedes. */
export function normalizarCiudad(ciudad: string): string {
  return ciudad
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

function normalizarCiudades(ciudades?: string[]): string[] {
  return [...new Set((ciudades ?? []).map(normalizarCiudad).filter(Boolean))];
}

@Injectable()
export class SedesService {
  constructor(private readonly prisma: PrismaService) {}

  // =========================================================================
  // CATÁLOGO DE SEDES
  // =========================================================================

  /**
   * Sedes del catálogo. `ciudades` filtra por una o varias ciudades a la vez (el selector del
   * frontend es un checklist de ciudades). Se normaliza igual que se guardan: MAYÚSCULAS y sin
   * tildes ("Bogotá" == "BOGOTA"), para que el filtro no dependa de cómo lo escriba el cliente.
   */
  async findAll(incluirInactivas = false, ciudades?: string[]) {
    const filtroCiudades = normalizarCiudades(ciudades);
    return this.prisma.sede.findMany({
      where: {
        ...(incluirInactivas ? {} : { estado: true }),
        ...(filtroCiudades.length ? { ciudad: { in: filtroCiudades } } : {}),
      },
      include: { alias: { select: { id: true, alias: true } } },
      orderBy: { codigo: 'asc' },
    });
  }

  /**
   * Ciudades con sedes activas, para pintar el checklist de ciudades. Se derivan de las sedes
   * (no hay tabla de ciudades): una ciudad existe mientras tenga al menos una sede.
   */
  async findCiudades() {
    const sedes = await this.prisma.sede.findMany({
      where: { estado: true },
      select: { id: true, codigo: true, nombre: true, ciudad: true },
      orderBy: { codigo: 'asc' },
    });

    const porCiudad = new Map<string, { id: number; codigo: string; nombre: string }[]>();
    let sedesSinCiudad = 0;
    for (const { ciudad, ...sede } of sedes) {
      const clave = ciudad ? normalizarCiudad(ciudad) : '';
      if (!clave) {
        sedesSinCiudad += 1;
        continue;
      }
      porCiudad.set(clave, [...(porCiudad.get(clave) ?? []), sede]);
    }

    return {
      ciudades: [...porCiudad.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'es'))
        .map(([ciudad, sedesDeLaCiudad]) => ({ ciudad, totalSedes: sedesDeLaCiudad.length, sedes: sedesDeLaCiudad })),
      sedesSinCiudad,
    };
  }

  async findOne(id: number) {
    const sede = await this.prisma.sede.findUnique({
      where: { id },
      include: { alias: { select: { id: true, alias: true } } },
    });
    if (!sede) throw new NotFoundException('Sede no encontrada');
    return sede;
  }

  /**
   * Resuelve texto libre a Sede canónica: primero por código exacto, luego por alias. La
   * comparación es insensible a mayúsculas y a espacios porque los datos históricos vienen de
   * Excel y no tienen una forma única (" 77-1 ", "77 - 1").
   */
  async resolverSede(texto: string): Promise<{ id: number; codigo: string; nombre: string }> {
    const limpio = texto?.trim();
    if (!limpio) {
      throw new BadRequestException('La sede es obligatoria.');
    }

    const porCodigo = await this.prisma.sede.findFirst({
      where: {
        estado: true,
        OR: [{ codigo: { equals: limpio, mode: 'insensitive' } }, { nombre: { equals: limpio, mode: 'insensitive' } }],
      },
    });
    if (porCodigo) return { id: porCodigo.id, codigo: porCodigo.codigo, nombre: porCodigo.nombre };

    const porAlias = await this.prisma.sedeAlias.findFirst({
      where: { alias: { equals: limpio, mode: 'insensitive' } },
      include: { sede: true },
    });
    if (porAlias) return { id: porAlias.sede.id, codigo: porAlias.sede.codigo, nombre: porAlias.sede.nombre };

    throw new BadRequestException(
      `La sede "${limpio}" no está en el catálogo. Regístrala primero en /sedes para que las actas y ` +
        'los inventarios usen siempre el código canónico.',
    );
  }

  async create(dto: CrearSedeDto) {
    const codigo = dto.codigo.trim().toUpperCase();
    const existente = await this.prisma.sede.findUnique({ where: { codigo } });
    if (existente) {
      throw new BadRequestException(`Ya existe una sede con el código "${codigo}".`);
    }

    return this.prisma.$transaction(async (tx) => {
      const sede = await tx.sede.create({
        data: { codigo, nombre: dto.nombre.trim(), ciudad: dto.ciudad?.trim() || null },
      });

      // El alias del propio código se crea siempre: así resolverSede() encuentra la sede aunque
      // alguien la busque por el código en minúsculas o con espacios.
      await tx.sedeAlias.createMany({
        data: [{ alias: codigo, idSede: sede.id }, ...(dto.alias ?? []).map((a) => ({ alias: a.trim(), idSede: sede.id }))],
        skipDuplicates: true,
      });

      return sede;
    });
  }

  /** Agrega variantes de escritura (p.ej. después de leer un Excel con "calle 77 #2"). */
  async agregarAlias(idSede: number, alias: string[]) {
    const sede = await this.findOne(idSede);

    const creados = await this.prisma.$transaction(async (tx) => {
      const resultado = await tx.sedeAlias.createMany({
        data: alias.map((a) => ({ alias: a.trim(), idSede: sede.id })),
        skipDuplicates: true,
      });
      return resultado.count;
    });

    return { idSede: sede.id, aliasCreados: creados, aliasOmitidos: alias.length - creados };
  }

  // =========================================================================
  // CHECKLIST DE INVENTARIO POR SEDE
  // =========================================================================

  /**
   * Abre una verificación de inventario en una sede. Cada ejecución es una fila nueva con todos
   * los ítems del catálogo en PENDIENTE: nunca se sobrescribe una verificación anterior, porque el
   * valor de esto es justamente el histórico ("qué se verificó en la sede X el día tal").
   *
   * Los ítems se crean desde el enum TipoItemChecklistSede, no desde lo que mande el cliente: el
   * frontend dibuja las casillas a partir del catálogo y solo las resuelve.
   */
  async crearChecklist(dto: CrearChecklistSedeDto, usuarioId: number) {
    const sede = await this.resolverSede(dto.sede);

    // Si viene un código de operación, debe existir de verdad: enlazar el checklist con un código
    // inexistente dejaría un vínculo que no se puede reconstruir.
    if (dto.codigoOperacion) {
      const existeOperacion = await this.prisma.asignacion.findFirst({
        where: { codigoOperacion: dto.codigoOperacion },
        select: { id: true },
      });
      if (!existeOperacion) {
        throw new BadRequestException(
          `No existe ninguna operación con el código "${dto.codigoOperacion}": el checklist no se puede enlazar a ella.`,
        );
      }
    }

    const checklist = await this.prisma.checklistSede.create({
      data: {
        idSede: sede.id,
        idUsuario: usuarioId,
        observaciones: dto.observaciones?.trim() || null,
        codigoOperacion: dto.codigoOperacion ?? null,
        items: {
          create: Object.values(TipoItemChecklistSede).map((tipoItem) => ({ tipoItem, resultado: ResultadoItemChecklist.PENDIENTE })),
        },
      },
      include: { items: { orderBy: { tipoItem: 'asc' } }, sede: true },
    });

    return checklist;
  }

  findChecklists(idSede: number, estado?: EstadoChecklistSede, q?: PaginacionQuery) {
    const where = { idSede, ...(estado ? { estado } : {}) };
    return paginarConsulta(
      q,
      () => this.prisma.checklistSede.count({ where }),
      (rango) =>
        this.prisma.checklistSede.findMany({
          where,
          include: { sede: true, usuario: { select: { id: true, nombre: true } }, items: { orderBy: { tipoItem: 'asc' } } },
          orderBy: { fecha: 'desc' },
          ...rango,
        }),
    );
  }

  async findChecklistById(id: number) {
    const checklist = await this.prisma.checklistSede.findUnique({
      where: { id },
      include: { sede: true, usuario: { select: { id: true, nombre: true } }, items: { orderBy: { tipoItem: 'asc' } } },
    });
    if (!checklist) throw new NotFoundException('Checklist no encontrado');
    return checklist;
  }

  /**
   * Resuelve un ítem y recalcula el estado de la cabecera.
   *
   * FINALIZADO solo cuando NO queda ningún ítem PENDIENTE (NO_CUMPLE y NO_APLICA son decisiones
   * tomadas, no pendientes): es la diferencia entre "cerrado con hallazgos" y "cerrado sin mirar".
   */
  async resolverItem(idChecklist: number, tipoItem: TipoItemChecklistSede, dto: ResolverItemChecklistDto, usuarioId: number) {
    const checklist = await this.prisma.checklistSede.findUnique({ where: { id: idChecklist } });
    if (!checklist) throw new NotFoundException('Checklist no encontrado');

    if (checklist.estado === EstadoChecklistSede.ANULADO) {
      throw new BadRequestException('El checklist está anulado y no admite cambios.');
    }
    if (!Object.values(TipoItemChecklistSede).includes(tipoItem)) {
      throw new BadRequestException(
        `"${tipoItem}" no es un ítem del catálogo. Ítems válidos: ${Object.values(TipoItemChecklistSede).join(', ')}`,
      );
    }
    if (dto.resultado === ResultadoItemChecklist.NO_CUMPLE && !dto.observacion?.trim() && dto.cantidadDetectada === undefined) {
      throw new BadRequestException(
        `Marcar "${tipoItem}" como NO_CUMPLE requiere una observación o una cantidad detectada: ` +
          'un hallazgo sin detalle no es accionable. (CUMPLE y NO_APLICA no la requieren.)',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.checklistSedeItem.upsert({
        where: { idChecklistSede_tipoItem: { idChecklistSede: idChecklist, tipoItem } },
        create: {
          idChecklistSede: idChecklist,
          tipoItem,
          resultado: dto.resultado,
          observacion: dto.observacion?.trim() || null,
          cantidadDetectada: dto.cantidadDetectada,
          idUsuario: usuarioId,
        },
        update: {
          resultado: dto.resultado,
          observacion: dto.observacion?.trim() || null,
          cantidadDetectada: dto.cantidadDetectada,
          idUsuario: usuarioId,
          fecha: new Date(),
        },
      });

      const pendientes = await tx.checklistSedeItem.count({
        where: { idChecklistSede: idChecklist, resultado: ResultadoItemChecklist.PENDIENTE },
      });

      const estado: EstadoChecklistSede =
        checklist.estado === EstadoChecklistSede.FINALIZADO
          ? // Reabrir por corregir un ítem es legítimo; no hace falta des-finalizar a mano.
            EstadoChecklistSede.FINALIZADO
          : pendientes === 0
            ? EstadoChecklistSede.FINALIZADO
            : EstadoChecklistSede.EN_PROCESO;

      await tx.checklistSede.update({ where: { id: idChecklist }, data: { estado } });

      return { item, estadoChecklist: estado, pendientes };
    });
  }

  /** Cierra la verificación. No se puede cerrar con ítems PENDIENTE: "cerrar" no es "mirar". */
  async finalizarChecklist(id: number, observaciones?: string) {
    const checklist = await this.findChecklistById(id);

    if (checklist.estado === EstadoChecklistSede.ANULADO) {
      throw new BadRequestException('El checklist está anulado.');
    }
    const pendientes = checklist.items.filter((i) => i.resultado === ResultadoItemChecklist.PENDIENTE);
    if (pendientes.length > 0) {
      throw new BadRequestException(
        `No se puede finalizar: quedan ${pendientes.length} ítems sin resolver (${pendientes
          .map((i) => i.tipoItem)
          .join(', ')}).`,
      );
    }

    return this.prisma.checklistSede.update({
      where: { id },
      data: {
        estado: EstadoChecklistSede.FINALIZADO,
        observaciones: observaciones?.trim() || checklist.observaciones,
      },
      include: { items: true, sede: true },
    });
  }

  async anularChecklist(id: number, motivo: string) {
    if (!motivo?.trim()) throw new BadRequestException('El motivo de anulación es obligatorio.');

    const checklist = await this.prisma.checklistSede.update({
      where: { id },
      data: { estado: EstadoChecklistSede.ANULADO, observaciones: motivo.trim() },
      include: { sede: true },
    });
    return checklist;
  }

  /**
   * Totales por sede para el dashboard: cuántos ítems se fallaron y cuántas unidades se
   * detectaron. Va por groupBy (no agregación en memoria) porque son todas las verificaciones
   * históricas, no un checklist.
   */
  async estadisticas(idSede?: number) {
    const itemsPorResultado = await this.prisma.checklistSedeItem.groupBy({
      by: ['tipoItem', 'resultado'],
      where: idSede
        ? { checklistSede: { idSede } }
        : { checklistSede: { estado: { in: [EstadoChecklistSede.EN_PROCESO, EstadoChecklistSede.FINALIZADO] } } },
      _count: { _all: true },
      _sum: { cantidadDetectada: true },
    });

    return itemsPorResultado.map((fila) => ({
      tipoItem: fila.tipoItem,
      resultado: fila.resultado,
      cantidadChecklists: fila._count._all,
      unidadesDetectadas: fila._sum.cantidadDetectada ?? 0,
    }));
  }
}