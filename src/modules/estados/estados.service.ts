import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class EstadosService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.estado.findMany();
  }
}
