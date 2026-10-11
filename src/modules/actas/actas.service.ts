import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class ActasService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(desde?: Date, hasta?: Date, q?: PaginacionQuery) {
    const where: Prisma.ActaWhereInput = { fechaGeneracion: desde || hasta ? { gte: desde, lte: hasta } : undefined };
    return paginarConsulta(
      q,
      () => this.prisma.acta.count({ where }),
      (rango) =>
        this.prisma.acta.findMany({
          where,
          include: { asignacion: { include: { activo: true, empleado: true } }, usuario: true },
          orderBy: { fechaGeneracion: 'desc' },
          ...rango,
        }),
    );
  }
}
