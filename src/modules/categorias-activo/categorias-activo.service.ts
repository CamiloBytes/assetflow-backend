import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCategoriaDto } from './dto/create-categoria.dto';

@Injectable()
export class CategoriasActivoService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.categoriaActivo.findMany();
  }

  create(dto: CreateCategoriaDto) {
    return this.prisma.categoriaActivo.create({ data: dto });
  }
}
