import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateUsuarioDto } from './dto/create-usuario.dto';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { FirmaService } from '../actas-generador/services/firma.service';
import { PermisosService } from '../permisos/permisos.service';
import { StorageService } from '../actas-generador/services/storage.service';

const SALT_ROUNDS = 12;

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly firmaService: FirmaService,
    private readonly storageService: StorageService,
    private readonly permisos: PermisosService,
  ) {}

  // --- Perfil del usuario autenticado ---

  async obtenerPerfil(id: number) {
    const u = await this.prisma.usuarioSistema.findUnique({
      where: { id },
      select: { id: true, email: true, nombre: true, documento: true, telefono: true, rutaFirma: true, rol: { select: { nombre: true } } },
    });
    if (!u) throw new NotFoundException('Usuario no encontrado');
    const { rutaFirma, rol, ...resto } = u;
    return { ...resto, rol: rol.nombre, tieneFirma: Boolean(rutaFirma) };
  }

  async actualizarPerfil(id: number, dto: UpdateProfileDto) {
    const actual = await this.prisma.usuarioSistema.findUnique({ where: { id }, select: { documento: true } });
    if (!actual) throw new NotFoundException('Usuario no encontrado');

    // La cédula se carga una sola vez: con una ya registrada solo la corrige ADMIN_SISTEMA.
    let documento: string | undefined;
    if (dto.documento && dto.documento !== actual.documento) {
      if (actual.documento) {
        throw new ForbiddenException('La cédula ya fue registrada y no se puede modificar. Solicita el cambio al administrador.');
      }
      const otro = await this.prisma.usuarioSistema.findUnique({ where: { documento: dto.documento } });
      if (otro && otro.id !== id) throw new ConflictException('Ya existe un usuario con ese documento');
      documento = dto.documento;
    }

    await this.prisma.usuarioSistema.update({ where: { id }, data: { documento, telefono: dto.telefono } });
    return this.obtenerPerfil(id);
  }

  async guardarFirma(id: number, dataUrl: string) {
    const { buffer, extension } = this.firmaService.decodificar(dataUrl, 'firma');
    const ruta = await this.storageService.guardarFirmaUsuario(buffer, id, extension);
    await this.prisma.usuarioSistema.update({ where: { id }, data: { rutaFirma: ruta } });
    return { success: true, tieneFirma: true };
  }

  /** Igual que guardarFirma, pero la imagen llega como archivo (multipart) en vez de data URL. */
  async guardarFirmaArchivo(id: number, buffer: Buffer) {
    const { buffer: validado, extension } = this.firmaService.validarArchivo(buffer, 'firma');
    const ruta = await this.storageService.guardarFirmaUsuario(validado, id, extension);
    await this.prisma.usuarioSistema.update({ where: { id }, data: { rutaFirma: ruta } });
    return { success: true, tieneFirma: true };
  }

  async obtenerFirma(id: number): Promise<{ buffer: Buffer; mimeType: string }> {
    const u = await this.prisma.usuarioSistema.findUnique({ where: { id }, select: { rutaFirma: true } });
    if (!u?.rutaFirma || !(await this.storageService.existe(u.rutaFirma))) {
      throw new NotFoundException('Aún no has cargado una firma en tu perfil');
    }
    return {
      buffer: await this.storageService.leer(u.rutaFirma),
      mimeType: u.rutaFirma.endsWith('.png') ? 'image/png' : 'image/jpeg',
    };
  }

  async eliminarFirma(id: number) {
    const u = await this.prisma.usuarioSistema.findUnique({ where: { id }, select: { rutaFirma: true } });
    if (u?.rutaFirma) await this.storageService.eliminar(u.rutaFirma);
    await this.prisma.usuarioSistema.update({ where: { id }, data: { rutaFirma: null } });
    return { success: true, tieneFirma: false };
  }

  async findAll(q?: PaginacionQuery) {
    const { items, ...meta } = await paginarConsulta(
      q,
      () => this.prisma.usuarioSistema.count(),
      (rango) =>
        this.prisma.usuarioSistema.findMany({
          select: { id: true, email: true, nombre: true, documento: true, estado: true, rol: true, createdAt: true, sede: { select: { id: true, codigo: true, nombre: true } } },
          orderBy: { id: 'asc' },
          ...rango,
        }),
    );
    // `permisosPersonalizados`: el admin le quitó al usuario alguna capacidad de su rol.
    return { items: items.map((u) => ({ ...u, permisosPersonalizados: this.permisos.esPersonalizado(u.rol.nombre, u.id) })), ...meta };
  }

  findFormadores() {
    return this.prisma.usuarioSistema.findMany({
      where: { estado: true },
      select: { id: true, email: true, nombre: true, rol: { select: { nombre: true } } },
      orderBy: { nombre: 'asc' },
    });
  }

  async create(dto: CreateUsuarioDto) {
    const existente = await this.prisma.usuarioSistema.findUnique({ where: { email: dto.email } });
    if (existente) throw new ConflictException('Ya existe un usuario con ese correo');

    const existenteDocumento = await this.prisma.usuarioSistema.findUnique({ where: { documento: dto.documento } });
    if (existenteDocumento) throw new ConflictException('Ya existe un usuario con ese documento');

    const idSede = await this.resolverSedePrincipal(dto.idRol, dto.idSede, null);

    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    const usuario = await this.prisma.usuarioSistema.create({
      data: { email: dto.email, nombre: dto.nombre, documento: dto.documento, passwordHash, idRol: dto.idRol, idSede },
      select: { id: true, email: true, nombre: true, documento: true, idRol: true, estado: true, idSede: true },
    });
    return usuario;
  }

  /**
   * Sede principal según el rol: TECNICO y TECNICO_II la necesitan (sin sede no reciben avisos de
   * solicitudes); el resto no la usa y se guarda sin sede. `actual` es la que ya tiene el usuario
   * (un cambio de rol conserva la sede si no se envía otra).
   */
  private async resolverSedePrincipal(idRol: number, idSede: number | undefined, actual: number | null): Promise<number | null> {
    const rol = await this.prisma.rol.findUnique({ where: { id: idRol } });
    if (!rol) throw new NotFoundException('El rol indicado no existe');
    if (rol.nombre !== RolNombre.TECNICO && rol.nombre !== RolNombre.TECNICO_II) return null;
    const elegida = idSede ?? actual;
    if (elegida == null) throw new BadRequestException('La sede principal es obligatoria para un técnico.');
    const sede = await this.prisma.sede.findFirst({ where: { id: elegida, estado: true } });
    if (!sede) throw new BadRequestException('La sede indicada no existe o está inactiva.');
    return elegida;
  }

  private async exigirExistente(id: number) {
    const u = await this.prisma.usuarioSistema.findUnique({ where: { id }, select: { id: true } });
    if (!u) throw new NotFoundException('Usuario no encontrado');
  }

  async actualizar(id: number, dto: UpdateUsuarioDto) {
    await this.exigirExistente(id);
    if (dto.email) {
      const existente = await this.prisma.usuarioSistema.findUnique({ where: { email: dto.email } });
      if (existente && existente.id !== id) throw new ConflictException('Ya existe un usuario con ese correo');
    }
    if (dto.documento) {
      const existenteDocumento = await this.prisma.usuarioSistema.findUnique({ where: { documento: dto.documento } });
      if (existenteDocumento && existenteDocumento.id !== id) throw new ConflictException('Ya existe un usuario con ese documento');
    }

    // Rol y sede se validan juntos: un técnico siempre debe quedar con sede, y al dejar de ser
    // técnico (o bajar a nivel 1) se retiran la sede y las coberturas que ya no le corresponden.
    let idSede: number | null | undefined;
    let limpiarCoberturas = false;
    if (dto.idRol !== undefined || dto.idSede !== undefined) {
      const actual = await this.prisma.usuarioSistema.findUnique({ where: { id }, select: { idRol: true, idSede: true } });
      const idRol = dto.idRol ?? actual!.idRol;
      idSede = await this.resolverSedePrincipal(idRol, dto.idSede, actual!.idSede);
      const rol = await this.prisma.rol.findUnique({ where: { id: idRol } });
      limpiarCoberturas = rol?.nombre !== RolNombre.TECNICO_II;
    }

    const usuario = await this.prisma.usuarioSistema.update({
      where: { id },
      data: { nombre: dto.nombre, email: dto.email, documento: dto.documento, idRol: dto.idRol, ...(idSede !== undefined ? { idSede } : {}) },
      select: { id: true, email: true, nombre: true, documento: true, idRol: true, estado: true, idSede: true },
    });
    if (limpiarCoberturas) await this.prisma.usuarioSedeCobertura.deleteMany({ where: { idUsuario: id } });
    return usuario;
  }

  async desactivar(id: number) {
    await this.exigirExistente(id);
    return this.prisma.usuarioSistema.update({
      where: { id },
      data: { estado: false, refreshTokenHash: null },
      select: { id: true, email: true, estado: true },
    });
  }

  /** Revierte una desactivación. No reactiva intentosFallidos/bloqueadoHasta: si estaba bloqueado
   * por intentos fallidos de login (no por desactivación), eso sigue su propio vencimiento. */
  async activar(id: number) {
    await this.exigirExistente(id);
    return this.prisma.usuarioSistema.update({
      where: { id },
      data: { estado: true },
      select: { id: true, email: true, estado: true },
    });
  }
}
