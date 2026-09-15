import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class ActasService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(desde?: Date, hasta?: Date) {
    return this.prisma.acta.findMany({
      where: {
        fechaGeneracion: desde || hasta ? { gte: desde, lte: hasta } : undefined,
      },
      include: { asignacion: { include: { activo: true, empleado: true } }, usuario: true },
      orderBy: { fechaGeneracion: 'desc' },
    });
  }
}
