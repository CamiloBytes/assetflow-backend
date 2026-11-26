import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { NivelAccesoSede } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RolNombre } from '../../common/enums/rol.enum';

export interface AccesoSedes {
  /** true = administrador: ve todas las sedes (no se filtra). */
  todas: boolean;
  /** Sedes donde puede recibir avisos y aprobar/rechazar (principal + coberturas EDITAR vigentes). */
  editar: number[];
  /** Sedes de cobertura solo lectura (VER vigentes que no sean también EDITAR). */
  ver: number[];
}

export interface CoberturaEntrada {
  idSede: number;
  nivel: NivelAccesoSede;
  fechaFin?: string | null;
}

/** Filtro `activo.idSede` para colas: undefined = sin filtro (administración). Sin sedes = no ve nada. */
export function filtroSedesActivo(acceso: AccesoSedes): { idSede: { in: number[] } } | undefined {
  return acceso.todas ? undefined : { idSede: { in: [...acceso.editar, ...acceso.ver] } };
}

/** true si el técnico solo puede mirar esa sede (cobertura VER). Administración y sede propia: false. */
export function esSoloLectura(acceso: AccesoSedes, idSede: number | null): boolean {
  return !acceso.todas && (idSede === null || !acceso.editar.includes(idSede));
}

/** 403 si el técnico no puede ACTUAR sobre esa sede (ajena, sin sede o cobertura solo-Ver). */
export function exigirSedeEditable(acceso: AccesoSedes, idSede: number | null): void {
  if (esSoloLectura(acceso, idSede)) {
    throw new ForbiddenException('No tienes permiso para actuar sobre solicitudes de esta sede.');
  }
}

const ROLES_CON_SEDE: string[] = [RolNombre.TECNICO, RolNombre.TECNICO_II];

/** Una cobertura sin fecha de fin es indefinida; con fecha, vale hasta ese instante. */
export function coberturaVigente(c: { fechaFin: Date | null }, ahora = new Date()): boolean {
  return c.fechaFin === null || c.fechaFin.getTime() > ahora.getTime();
}

/**
 * Qué sedes puede atender un técnico. Se lee de BD en cada petición (no del JWT): un traslado o una
 * cobertura de vacaciones surte efecto sin cerrar sesión, y el vencimiento se evalúa al consultar.
 */
@Injectable()
export class SedesAccesoService {
  constructor(private readonly prisma: PrismaService) {}

  async accesoDe(idUsuario: number, rol: string): Promise<AccesoSedes> {
    if (rol === RolNombre.ADMIN_ACTIVOS_TI || rol === RolNombre.ADMIN_SISTEMA) {
      return { todas: true, editar: [], ver: [] };
    }
    const usuario = await this.prisma.usuarioSistema.findUnique({
      where: { id: idUsuario },
      select: { idSede: true, sedesCobertura: { select: { idSede: true, nivel: true, fechaFin: true } } },
    });
    const editar = new Set<number>();
    const ver = new Set<number>();
    if (usuario?.idSede != null) editar.add(usuario.idSede);
    // Solo el nivel 2 admite sedes de cobertura (el PUT ya lo impide; aquí se ignora cualquier fila ajena).
    if (rol === RolNombre.TECNICO_II) {
      for (const c of usuario?.sedesCobertura ?? []) {
        if (!coberturaVigente(c)) continue;
        (c.nivel === NivelAccesoSede.EDITAR ? editar : ver).add(c.idSede);
      }
    }
    for (const id of editar) ver.delete(id);
    return { todas: false, editar: [...editar], ver: [...ver] };
  }

  /** Estado para la pantalla de permisos. */
  async obtener(idUsuario: number) {
    const u = await this.prisma.usuarioSistema.findUnique({
      where: { id: idUsuario },
      select: {
        id: true,
        rol: { select: { nombre: true } },
        sede: { select: { id: true, codigo: true, nombre: true } },
        sedesCobertura: { select: { idSede: true, nivel: true, fechaFin: true, sede: { select: { codigo: true, nombre: true } } } },
      },
    });
    if (!u) throw new NotFoundException('Usuario no encontrado');
    return {
      idUsuario: u.id,
      rol: u.rol.nombre,
      aplica: ROLES_CON_SEDE.includes(u.rol.nombre),
      admiteCobertura: u.rol.nombre === RolNombre.TECNICO_II,
      sedePrincipal: u.sede,
      coberturas: u.sedesCobertura.map((c) => ({
        idSede: c.idSede,
        codigo: c.sede.codigo,
        nombre: c.sede.nombre,
        nivel: c.nivel,
        fechaFin: c.fechaFin,
        vigente: coberturaVigente(c),
      })),
    };
  }

  /** Reemplaza la sede principal y las coberturas del usuario. */
  async guardar(idUsuario: number, dto: { idSedePrincipal: number | null; coberturas: CoberturaEntrada[] }) {
    const usuario = await this.prisma.usuarioSistema.findUnique({ where: { id: idUsuario }, select: { rol: { select: { nombre: true } } } });
    if (!usuario) throw new NotFoundException('Usuario no encontrado');
    const rol = usuario.rol.nombre;
    if (!ROLES_CON_SEDE.includes(rol)) {
      throw new BadRequestException('Solo los técnicos (nivel 1 y 2) se asignan a una sede.');
    }
    if (dto.idSedePrincipal == null) throw new BadRequestException('La sede principal es obligatoria para un técnico.');
    if (dto.coberturas.length > 0 && rol !== RolNombre.TECNICO_II) {
      throw new BadRequestException('Solo el técnico nivel 2 admite sedes de cobertura.');
    }
    const ids = [dto.idSedePrincipal, ...dto.coberturas.map((c) => c.idSede)];
    if (new Set(dto.coberturas.map((c) => c.idSede)).size !== dto.coberturas.length) {
      throw new BadRequestException('Una sede de cobertura no puede repetirse.');
    }
    if (dto.coberturas.some((c) => c.idSede === dto.idSedePrincipal)) {
      throw new BadRequestException('La sede principal no puede repetirse como cobertura.');
    }
    const activas = await this.prisma.sede.count({ where: { id: { in: ids }, estado: true } });
    if (activas !== new Set(ids).size) throw new BadRequestException('Alguna de las sedes no existe o está inactiva.');

    const ahora = Date.now();
    const filas = dto.coberturas.map((c) => {
      const fechaFin = c.fechaFin ? new Date(c.fechaFin) : null;
      if (fechaFin && (Number.isNaN(fechaFin.getTime()) || fechaFin.getTime() <= ahora)) {
        throw new BadRequestException('La fecha de fin de una cobertura debe ser futura.');
      }
      return { idUsuario, idSede: c.idSede, nivel: c.nivel, fechaFin };
    });

    await this.prisma.$transaction([
      this.prisma.usuarioSistema.update({ where: { id: idUsuario }, data: { idSede: dto.idSedePrincipal } }),
      this.prisma.usuarioSedeCobertura.deleteMany({ where: { idUsuario } }),
      this.prisma.usuarioSedeCobertura.createMany({ data: filas }),
    ]);
    return this.obtener(idUsuario);
  }
}
