import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RolNombre } from '../../common/enums/rol.enum';
import { CATALOGO_PERMISOS, CLAVES_PERMISOS, rolPuedeRecibir } from './permisos.catalog';

const CAPACIDADES_INTRODUCIDAS_POR_MIGRACIONES = [
  'ACTIVOS_EDITAR',
  'TRASLADOS_CREAR',
  'TRASLADOS_VERIFICAR',
  'TRASLADOS_CANCELAR',
  'DESCUENTOS_VER_HISTORIAL',
];

@Injectable()
export class PermisosService implements OnModuleInit {
  private readonly logger = new Logger(PermisosService.name);
  private cache = new Map<string, Set<string>>();
  // idUsuario -> capacidades del rol que se le quitaron a ese usuario
  private denegados = new Map<number, Set<string>>();

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    await this.sembrarSiVacia();
    await this.recargar();
  }

  /**
   * Siembra solo con la tabla vacía: un rol que el admin deja sin permisos no se repuebla.
   * Las migraciones que insertan capacidades dejan esas filas en una BD recién
   * creada; no cuenta como "ya configurada", o los roles quedarían sin ningún permiso por defecto.
   */
  private async sembrarSiVacia() {
    const configuradas = await this.prisma.rolPermiso.count({
      where: { capacidad: { notIn: CAPACIDADES_INTRODUCIDAS_POR_MIGRACIONES } },
    });
    if (configuradas > 0) return;
    const roles = await this.prisma.rol.findMany();
    const idPorNombre = new Map(roles.map((r) => [r.nombre as string, r.id]));
    const data = CATALOGO_PERMISOS.flatMap((c) =>
      c.porDefecto
        .filter((rol) => idPorNombre.has(rol))
        .map((rol) => ({ idRol: idPorNombre.get(rol)!, capacidad: c.clave })),
    );
    if (data.length) await this.prisma.rolPermiso.createMany({ data, skipDuplicates: true });
    this.logger.log(`Permisos por rol sembrados (${data.length} filas)`);
  }

  private async recargar() {
    const filas = await this.prisma.rolPermiso.findMany({ include: { rol: true } });
    const nuevo = new Map<string, Set<string>>();
    for (const f of filas) {
      // Defensa en profundidad: una fila fuera del techo (BD tocada a mano o anterior al techo) no vale.
      if (!rolPuedeRecibir(f.rol.nombre, f.capacidad)) {
        this.logger.warn(`Se ignora ${f.capacidad} en ${f.rol.nombre}: ese rol no puede recibirla`);
        continue;
      }
      const set = nuevo.get(f.rol.nombre) ?? new Set<string>();
      set.add(f.capacidad);
      nuevo.set(f.rol.nombre, set);
    }
    this.cache = nuevo;

    const den = await this.prisma.usuarioPermisoDenegado.findMany();
    const mapa = new Map<number, Set<string>>();
    for (const d of den) {
      const set = mapa.get(d.idUsuario) ?? new Set<string>();
      set.add(d.capacidad);
      mapa.set(d.idUsuario, set);
    }
    this.denegados = mapa;
  }

  /** Permiso efectivo = capacidad del rol y no denegada a ese usuario. */
  tiene(rol: string | undefined, clave: string, idUsuario?: number): boolean {
    if (!rol) return false;
    if (!(this.cache.get(rol)?.has(clave) ?? false)) return false;
    return !(idUsuario !== undefined && this.denegados.get(idUsuario)?.has(clave));
  }

  delRol(rol: string): string[] {
    return [...(this.cache.get(rol) ?? [])];
  }

  /** Capacidades efectivas de un usuario (las del rol menos las que se le quitaron). */
  delUsuario(rol: string, idUsuario: number): string[] {
    const den = this.denegados.get(idUsuario);
    return this.delRol(rol).filter((c) => !den?.has(c));
  }

  /** `true` si el usuario tiene menos capacidades habilitadas que su rol. */
  esPersonalizado(rol: string, idUsuario: number): boolean {
    return this.delUsuario(rol, idUsuario).length < this.delRol(rol).length;
  }

  /** Opciones que el admin puede marcar para un usuario: las de su rol, con su estado actual. */
  async obtenerDeUsuario(idUsuario: number) {
    const u = await this.prisma.usuarioSistema.findUnique({
      where: { id: idUsuario },
      include: { rol: true },
    });
    if (!u) throw new NotFoundException('Usuario no encontrado');
    const efectivas = new Set(this.delUsuario(u.rol.nombre, u.id));
    const delRol = new Set(this.delRol(u.rol.nombre));
    return {
      idUsuario: u.id,
      email: u.email,
      nombre: u.nombre,
      rol: u.rol.nombre,
      capacidades: CATALOGO_PERMISOS.filter((c) => delRol.has(c.clave)).map(
        ({ clave, grupo, etiqueta }) => ({ clave, grupo, etiqueta, habilitado: efectivas.has(clave) }),
      ),
    };
  }

  /** `permisos` = capacidades que el usuario SÍ tendrá; deben ser un subconjunto de las de su rol. */
  async actualizarUsuario(idUsuario: number, permisos: string[], idActor?: number) {
    const u = await this.prisma.usuarioSistema.findUnique({
      where: { id: idUsuario },
      include: { rol: true },
    });
    if (!u) throw new NotFoundException('Usuario no encontrado');
    const delRol = this.delRol(u.rol.nombre);
    const fueraDelRol = permisos.filter((p) => !delRol.includes(p));
    if (fueraDelRol.length) {
      throw new BadRequestException(
        `Capacidades que el rol ${u.rol.nombre} no tiene: ${fueraDelRol.join(', ')}`,
      );
    }
    const elegidas = new Set(permisos);
    const quitar = delRol.filter((c) => !elegidas.has(c));
    await this.prisma.$transaction([
      this.prisma.usuarioPermisoDenegado.deleteMany({ where: { idUsuario } }),
      this.prisma.usuarioPermisoDenegado.createMany({
        data: quitar.map((capacidad) => ({ idUsuario, capacidad })),
      }),
    ]);
    await this.recargar();
    this.logger.warn(
      `Permisos del usuario ${idUsuario} cambiados por usuario ${idActor ?? 'desconocido'}: quitados [${quitar.join(', ')}]`,
    );
    return this.obtenerDeUsuario(idUsuario);
  }

  async obtenerConfiguracion() {
    const roles = await this.prisma.rol.findMany({ orderBy: { id: 'asc' } });
    return {
      capacidades: CATALOGO_PERMISOS.map(({ clave, grupo, etiqueta }) => ({ clave, grupo, etiqueta })),
      roles: roles.map((r) => ({ nombre: r.nombre, descripcion: r.descripcion, permisos: this.delRol(r.nombre) })),
    };
  }

  async actualizarRol(nombre: RolNombre, permisos: string[], idActor?: number) {
    const invalidas = permisos.filter((p) => !CLAVES_PERMISOS.has(p));
    if (invalidas.length) {
      throw new BadRequestException(`Capacidades desconocidas: ${invalidas.join(', ')}`);
    }
    const noPermitidas = permisos.filter((p) => !rolPuedeRecibir(nombre, p));
    if (noPermitidas.length) {
      throw new BadRequestException(`El rol ${nombre} no puede recibir estas capacidades: ${noPermitidas.join(', ')}`);
    }
    const rol = await this.prisma.rol.findUnique({ where: { nombre } });
    if (!rol) throw new BadRequestException('Rol no encontrado');
    const unicas = [...new Set(permisos)];
    await this.prisma.$transaction([
      this.prisma.rolPermiso.deleteMany({ where: { idRol: rol.id } }),
      this.prisma.rolPermiso.createMany({ data: unicas.map((capacidad) => ({ idRol: rol.id, capacidad })) }),
    ]);
    await this.recargar();
    this.logger.warn(
      `Permisos del rol ${nombre} cambiados por usuario ${idActor ?? 'desconocido'}: [${unicas.join(', ')}]`,
    );
    return { nombre, permisos: this.delRol(nombre) };
  }
}
