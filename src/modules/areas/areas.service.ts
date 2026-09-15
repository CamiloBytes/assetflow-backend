import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateAreaDto } from './dto/create-area.dto';

@Injectable()
export class AreasService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.area.findMany();
  }

  create(dto: CreateAreaDto) {
    return this.prisma.area.create({ data: { nombre: dto.nombre } });
  }
}
