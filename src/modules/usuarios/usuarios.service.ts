import { ConflictException, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUsuarioDto } from './dto/create-usuario.dto';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';

const SALT_ROUNDS = 12;

@Injectable()
export class UsuariosService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.usuarioSistema.findMany({
      select: { id: true, email: true, nombre: true, estado: true, rol: true, createdAt: true },
    });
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

    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    const usuario = await this.prisma.usuarioSistema.create({
      data: { email: dto.email, nombre: dto.nombre, passwordHash, idRol: dto.idRol },
      select: { id: true, email: true, nombre: true, idRol: true, estado: true },
    });
    return usuario;
  }

  async actualizar(id: number, dto: UpdateUsuarioDto) {
    if (dto.email) {
      const existente = await this.prisma.usuarioSistema.findUnique({ where: { email: dto.email } });
      if (existente && existente.id !== id) throw new ConflictException('Ya existe un usuario con ese correo');
    }

    return this.prisma.usuarioSistema.update({
      where: { id },
      data: { nombre: dto.nombre, email: dto.email },
      select: { id: true, email: true, nombre: true, idRol: true, estado: true },
    });
  }

  async desactivar(id: number) {
    return this.prisma.usuarioSistema.update({
      where: { id },
      data: { estado: false, refreshTokenHash: null },
      select: { id: true, email: true, estado: true },
    });
  }
}
