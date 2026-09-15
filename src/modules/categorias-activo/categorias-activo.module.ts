import { Module } from '@nestjs/common';
import { CategoriasActivoController } from './categorias-activo.controller';
import { CategoriasActivoService } from './categorias-activo.service';

@Module({
  controllers: [CategoriasActivoController],
  providers: [CategoriasActivoService],
})
export class CategoriasActivoModule {}
