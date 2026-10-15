import { Injectable } from '@nestjs/common';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class LotesComprasService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(q?: PaginacionQuery) {
    return paginarConsulta(
      q,
      () => this.prisma.loteCompra.count(),
      (rango) => this.prisma.loteCompra.findMany({ include: { proveedor: true, activos: true }, orderBy: { fechaIngreso: 'desc' }, ...rango }),
    );
  }
}
