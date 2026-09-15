import { Controller, Get } from '@nestjs/common';
import { EstadosService } from './estados.service';

@Controller({ path: 'estados', version: '1' })
export class EstadosController {
  constructor(private readonly estadosService: EstadosService) {}

  @Get()
  findAll() {
    return this.estadosService.findAll();
  }
}
