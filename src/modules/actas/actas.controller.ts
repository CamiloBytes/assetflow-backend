import { Controller, Get, Query } from '@nestjs/common';
import { ActasService } from './actas.service';

@Controller({ path: 'actas', version: '1' })
export class ActasController {
  constructor(private readonly actasService: ActasService) {}

  @Get()
  findAll(@Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.actasService.findAll(desde ? new Date(desde) : undefined, hasta ? new Date(hasta) : undefined);
  }
}
