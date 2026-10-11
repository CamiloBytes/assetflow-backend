import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface CategoriaEstadistica {
  id: number;
  /** Slug estable derivado del nombre ("Pantallas" -> "pantallas"); es lo que va en la URL. */
  clave: string;
  nombre: string;
}

export function slugCategoria(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Traduce el `:categoria` de la URL (id numérico o slug del nombre) a una categoría real de
 * `categorias_activo`. No hay lista fija: crear la categoría "PC" en la BD habilita
 * `/estadisticas/activos/pc/...` sin tocar código.
 */
@Injectable()
export class CategoriaEstadisticaService {
  constructor(private readonly prisma: PrismaService) {}

  async resolver(param: string): Promise<CategoriaEstadistica> {
    const valor = param.trim();
    if (/^\d+$/.test(valor)) {
      const c = await this.prisma.categoriaActivo.findUnique({ where: { id: Number(valor) } });
      if (c) return this.aDto(c);
    } else {
      const slug = slugCategoria(valor);
      const todas = await this.prisma.categoriaActivo.findMany();
      const c = todas.find((x) => slugCategoria(x.nombreCategoria) === slug);
      if (c) return this.aDto(c);
    }
    throw new NotFoundException(`No existe la categoría de activos "${param}".`);
  }

  async listar(): Promise<CategoriaEstadistica[]> {
    const todas = await this.prisma.categoriaActivo.findMany({ orderBy: { id: 'asc' } });
    return todas.map((c) => this.aDto(c));
  }

  private aDto(c: { id: number; nombreCategoria: string }): CategoriaEstadistica {
    return { id: c.id, clave: slugCategoria(c.nombreCategoria), nombre: c.nombreCategoria };
  }
}
