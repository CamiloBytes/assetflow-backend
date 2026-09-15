import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class HistorialActivosService {
  constructor(private readonly prisma: PrismaService) {}

  findByActivo(idActivo: number) {
    return this.prisma.historialActivo.findMany({
      where: { idActivo },
      include: { usuario: { select: { id: true, email: true } } },
      orderBy: { fechaAccion: 'desc' },
    });
  }
}
