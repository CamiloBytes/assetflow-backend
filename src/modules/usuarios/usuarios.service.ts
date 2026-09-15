import { ConflictException, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUsuarioDto } from './dto/create-usuario.dto';

const SALT_ROUNDS = 12;

@Injectable()
export class UsuariosService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.usuarioSistema.findMany({
      select: { id: true, email: true, estado: true, rol: true, createdAt: true },
    });
  }

  async create(dto: CreateUsuarioDto) {
    const existente = await this.prisma.usuarioSistema.findUnique({ where: { email: dto.email } });
    if (existente) throw new ConflictException('Ya existe un usuario con ese correo');

    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    const usuario = await this.prisma.usuarioSistema.create({
      data: { email: dto.email, passwordHash, idRol: dto.idRol },
      select: { id: true, email: true, idRol: true, estado: true },
    });
    return usuario;
  }

  async desactivar(id: number) {
    return this.prisma.usuarioSistema.update({
      where: { id },
      data: { estado: false, refreshTokenHash: null },
      select: { id: true, email: true, estado: true },
    });
  }
}
