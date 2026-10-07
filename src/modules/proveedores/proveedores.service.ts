import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateProveedorDto } from './dto/create-proveedor.dto';
import { UpdateProveedorDto } from './dto/update-proveedor.dto';

@Injectable()
export class ProveedoresService {
  constructor(private readonly prisma: PrismaService) {}

  /** Solo proveedores activos (para selectores de lotes / licencias). */
  findAll() {
    return this.prisma.proveedor.findMany({ where: { estado: true }, orderBy: { nombre: 'asc' } });
  }

  /** Activos e inactivos, para la pantalla de administración. */
  findAllAdmin() {
    return this.prisma.proveedor.findMany({ orderBy: { nombre: 'asc' } });
  }

  async findOne(id: number) {
    const proveedor = await this.prisma.proveedor.findUnique({ where: { id } });
    if (!proveedor) throw new NotFoundException('Proveedor no encontrado');
    return proveedor;
  }

  async create(dto: CreateProveedorDto) {
    try {
      return await this.prisma.proveedor.create({ data: dto });
    } catch (e) {
      this.traducirNitDuplicado(e);
      throw e;
    }
  }

  async update(id: number, dto: UpdateProveedorDto) {
    await this.findOne(id);
    try {
      return await this.prisma.proveedor.update({ where: { id }, data: dto });
    } catch (e) {
      this.traducirNitDuplicado(e);
      throw e;
    }
  }

  /** Baja lógica: los lotes y licencias que lo referencian conservan su historial. */
  async cambiarEstado(id: number, estado: boolean) {
    await this.findOne(id);
    return this.prisma.proveedor.update({ where: { id }, data: { estado } });
  }

  private traducirNitDuplicado(e: unknown): void {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new ConflictException('Ya existe un proveedor con ese NIT');
    }
  }
}
