import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class LotesComprasService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.loteCompra.findMany({
      include: { proveedor: true, activos: true },
      orderBy: { fechaIngreso: 'desc' },
    });
  }
}
