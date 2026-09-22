import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { EstadoActivo } from '@prisma/client';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { DiademasService } from './diademas.service';
import { CreateDiademaDto } from './dto/create-diadema.dto';
import { CreateLoteDiademasDto } from './dto/create-lote-diademas.dto';
import { ImportarHistoricoDiademasDto } from './dto/importar-historico-diademas.dto';

@ApiTags('Diademas')
@Controller({ path: 'diademas', version: '1' })
export class DiademasController {
  constructor(private readonly diademasService: DiademasService) {}

  @Get()
  @ApiOperation({ summary: 'Listar diademas (inventario)' })
  @ApiQuery({ name: 'estado', required: false, enum: EstadoActivo })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findAll(
    @Query('estado') estado?: EstadoActivo,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.diademasService.findAll({
      estado,
      q,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('disponibles')
  @ApiOperation({ summary: 'Diademas disponibles para asignar' })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findDisponibles(
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.diademasService.findDisponibles(
      q,
      page ? parseInt(page, 10) : undefined,
      limit ? parseInt(limit, 10) : undefined,
    );
  }

  @Get('estadisticas')
  @ApiOperation({ summary: 'Estadísticas de diademas' })
  estadisticas() {
    return this.diademasService.estadisticas();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener diadema por ID' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.diademasService.findOne(id);
  }

  // --- Alta de diademas (antes vivía en /activos; ver diademas.service.ts) ---

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  @ApiOperation({ summary: 'Dar de alta una diadema individual' })
  create(@Body() dto: CreateDiademaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.diademasService.create(dto, user.id);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Post('lote')
  @ApiOperation({ summary: 'Dar de alta un lote de diademas (compra formal)' })
  createLote(@Body() dto: CreateLoteDiademasDto, @CurrentUser() user: AuthenticatedUser) {
    return this.diademasService.createLote(dto, user.id);
  }

  // NOTA DE SEGURIDAD: igual que en activos.controller.ts — filePath debe apuntar a un archivo
  // ya subido a una carpeta controlada por el backend, nunca a una ruta arbitraria del cliente.
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Post('carga-historica')
  @ApiOperation({ summary: 'Carga histórica de diademas desde Excel (uso puntual)' })
  importarHistorico(@Body() dto: ImportarHistoricoDiademasDto) {
    return this.diademasService.importarHistorico(dto.filePath);
  }
}
