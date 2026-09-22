import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateTipoActivoDto } from './dto/create-tipo-activo.dto';

@Injectable()
export class TiposActivoService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Catálogo de "identificadores padre". `q` busca (contiene, sin distinguir mayúsculas) sobre
   * identificadorPadre/marca/modelo — así "LOGI" encuentra "LOGITECH" y "LOGITECH-H390" por igual.
   */
  async findAll(filtros?: { idCategoriaActivo?: number; marca?: string; q?: string }) {
    return this.prisma.tipoActivo.findMany({
      where: {
        idCategoriaActivo: filtros?.idCategoriaActivo,
        marca: filtros?.marca ? { contains: filtros.marca, mode: 'insensitive' } : undefined,
        ...(filtros?.q
          ? {
              OR: [
                { identificadorPadre: { contains: filtros.q, mode: 'insensitive' } },
                { marca: { contains: filtros.q, mode: 'insensitive' } },
                { modelo: { contains: filtros.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: { categoria: true, _count: { select: { activos: true } } },
      orderBy: { identificadorPadre: 'asc' },
    });
  }

  async findOne(id: number) {
    const tipo = await this.prisma.tipoActivo.findUnique({
      where: { id },
      include: { categoria: true, _count: { select: { activos: true } } },
    });
    if (!tipo) throw new NotFoundException('Tipo de activo no encontrado');
    return tipo;
  }

  /** Alta manual y explícita de un nuevo identificador padre (ver punto 14: nunca automática). */
  async create(dto: CreateTipoActivoDto) {
    const existente = await this.prisma.tipoActivo.findUnique({
      where: { idCategoriaActivo_identificadorPadre: { idCategoriaActivo: dto.idCategoriaActivo, identificadorPadre: dto.identificadorPadre } },
    });
    if (existente) {
      throw new ConflictException(
        `Ya existe el identificador padre "${dto.identificadorPadre}" en esta categoría (id ${existente.id}).`,
      );
    }

    return this.prisma.tipoActivo.create({
      data: {
        idCategoriaActivo: dto.idCategoriaActivo,
        identificadorPadre: dto.identificadorPadre.trim(),
        marca: dto.marca.trim(),
        modelo: dto.modelo?.trim(),
        descripcion: dto.descripcion,
      },
    });
  }
}
