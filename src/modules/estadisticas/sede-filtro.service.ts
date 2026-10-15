import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** `Empleado.sede` y `ActaDocumento.sede` son texto libre: una Sede del catálogo se expande a su código, nombre y alias (sin distinguir mayúsculas). */
@Injectable()
export class SedeFiltroService {
  constructor(private readonly prisma: PrismaService) {}

  async textos(idSede: number): Promise<string[]> {
    const sede = await this.prisma.sede.findUnique({ where: { id: idSede }, include: { alias: true } });
    if (!sede) throw new NotFoundException(`No existe la sede #${idSede}.`);
    return [...new Set([sede.codigo, sede.nombre, ...sede.alias.map((a) => a.alias)].map((t) => t.trim()).filter(Boolean))];
  }

  /** Condiciones sobre una columna de sede; undefined sin filtro. */
  async condicionTexto(idSede?: number): Promise<Prisma.StringNullableFilter[] | undefined> {
    if (!idSede) return undefined;
    return (await this.textos(idSede)).map((t) => ({ equals: t, mode: 'insensitive' as const }));
  }

  /** Filtro de Empleado por campaña y sede; undefined sin filtros. */
  async empleado(filtros: { idArea?: number; idSede?: number }): Promise<Prisma.EmpleadoWhereInput | undefined> {
    const and: Prisma.EmpleadoWhereInput[] = [];
    if (filtros.idArea) and.push({ idArea: filtros.idArea });
    const sede = await this.condicionTexto(filtros.idSede);
    if (sede) and.push({ OR: sede.map((c) => ({ sede: c })) });
    return and.length ? { AND: and } : undefined;
  }
}
