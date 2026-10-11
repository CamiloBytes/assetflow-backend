import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * `Empleado.sede` y `ActaDocumento.sede` son texto libre (vienen de Excel/RRHH: "77-1", "CALLE 77-2",
 * "Tobérín"...). Para filtrar por una Sede del catálogo se expande a todos los textos con que se
 * conoce (código, nombre y alias) y se compara sin distinguir mayúsculas.
 */
@Injectable()
export class SedeFiltroService {
  constructor(private readonly prisma: PrismaService) {}

  async textos(idSede: number): Promise<string[]> {
    const sede = await this.prisma.sede.findUnique({ where: { id: idSede }, include: { alias: true } });
    if (!sede) throw new NotFoundException(`No existe la sede #${idSede}.`);
    return [...new Set([sede.codigo, sede.nombre, ...sede.alias.map((a) => a.alias)].map((t) => t.trim()).filter(Boolean))];
  }

  /** Condición sobre una columna de texto de sede, o undefined si no se filtra por sede. */
  async condicionTexto(idSede?: number): Promise<Prisma.StringNullableFilter[] | undefined> {
    if (!idSede) return undefined;
    return (await this.textos(idSede)).map((t) => ({ equals: t, mode: 'insensitive' as const }));
  }

  /** Filtro de Empleado combinando campaña (área) y sede; undefined si no hay ninguno. */
  async empleado(filtros: { idArea?: number; idSede?: number }): Promise<Prisma.EmpleadoWhereInput | undefined> {
    const and: Prisma.EmpleadoWhereInput[] = [];
    if (filtros.idArea) and.push({ idArea: filtros.idArea });
    const sede = await this.condicionTexto(filtros.idSede);
    if (sede) and.push({ OR: sede.map((c) => ({ sede: c })) });
    return and.length ? { AND: and } : undefined;
  }
}
