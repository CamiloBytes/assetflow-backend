import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { HistorialActivosService } from './historial-activos.service';

@Controller({ path: 'historial-activos', version: '1' })
export class HistorialActivosController {
  constructor(private readonly historialService: HistorialActivosService) {}

  @Get('activo/:idActivo')
  findByActivo(@Param('idActivo', ParseIntPipe) idActivo: number) {
    return this.historialService.findByActivo(idActivo);
  }
}
