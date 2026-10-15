import { Body, Controller, Get, Param, ParseEnumPipe, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { paginarOpcional } from '../../common/pagination/paginacion.util';
import { ListarSedesQueryDto } from './dto/listar-sedes.query.dto';
import { ListarChecklistsQueryDto } from './dto/listar-checklists.query.dto';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { EstadoChecklistSede, TipoItemChecklistSede } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { SedesService } from './sedes.service';
import { CrearSedeDto } from './dto/crear-sede.dto';
import { CrearChecklistSedeDto, ResolverItemChecklistDto } from './dto/checklist-sede.dto';

/**
 * Sedes y verificación de inventario por sede.
 *
 * Roles: lectura para cualquier autenticado (igual que el resto del catálogo); escritura del
 * catálogo y de las verificaciones para TI. El checklist lo hace quien recorre la sede, así que
 * TECNICO también puede abrirlo y resolverlo.
 */
@ApiTags('Sedes')
@Controller({ path: 'sedes', version: '1' })
export class SedesController {
  constructor(private readonly sedesService: SedesService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar sedes (catálogo canónico + aliases conocidos)',
    description: 'Filtro opcional `ciudades` (separadas por coma): /sedes?ciudades=BOGOTA,BARRANQUILLA',
  })
  async findAll(@Query() q: ListarSedesQueryDto) {
    return paginarOpcional(await this.sedesService.findAll(false, q.ciudades?.split(',')), q);
  }

  // Estática: debe ir antes de ':id'.
  @Get('ciudades')
  @ApiOperation({ summary: 'Ciudades con sedes activas (opciones del checklist de ciudades)' })
  findCiudades() {
    return this.sedesService.findCiudades();
  }

  @Get('estadisticas')
  @ApiOperation({ summary: 'Totales de ítems por resultado (sede o global)' })
  estadisticas(@Query('sedeId') sedeId?: string) {
    return this.sedesService.estadisticas(sedeId ? Number(sedeId) || undefined : undefined);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de una sede' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.sedesService.findOne(id);
  }

  @Post()
  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('SEDES_ADMINISTRAR')
  @ApiOperation({ summary: 'Registrar sede (crea también el alias de su propio código)' })
  create(@Body() dto: CrearSedeDto) {
    return this.sedesService.create(dto);
  }

  @Post(':id/aliases')
  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('SEDES_ADMINISTRAR')
  @ApiOperation({ summary: 'Agregar variantes de escritura de la sede (aliases)' })
  agregarAlias(@Param('id', ParseIntPipe) id: number, @Body() body: { alias: string[] }) {
    return this.sedesService.agregarAlias(id, body.alias ?? []);
  }

  // =========================================================================
  // CHECKLIST DE INVENTARIO
  // =========================================================================

  @Get('checklists/:idChecklist')
  @ApiOperation({ summary: 'Detalle de una verificación con sus ítems' })
  findChecklist(@Param('idChecklist', ParseIntPipe) idChecklist: number) {
    return this.sedesService.findChecklistById(idChecklist);
  }

  @Get(':id/checklists')
  @ApiOperation({ summary: 'Verificaciones de inventario de una sede (histórico completo)' })
  findChecklists(@Param('id', ParseIntPipe) id: number, @Query() q: ListarChecklistsQueryDto) {
    return this.sedesService.findChecklists(id, q.estado, q);
  }

  @Post('checklists')
  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('CHECKLIST_SEDE_OPERAR')
  @ApiOperation({
    summary: 'Abrir verificación de inventario en la sede',
    description:
      'Crea una fila nueva con todos los ítems del catálogo en PENDIENTE. No sobrescribe verificaciones ' +
      'anteriores. La sede va como texto (se resuelve contra el catálogo y sus aliases).',
  })
  crearChecklist(@Body() dto: CrearChecklistSedeDto, @CurrentUser() user: { id: number }) {
    return this.sedesService.crearChecklist(dto, user.id);
  }

  @Patch('checklists/:idChecklist/items/:tipoItem')
  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('CHECKLIST_SEDE_OPERAR')
  @ApiOperation({ summary: 'Resolver un ítem del checklist (recalcula el estado de la cabecera)' })
  resolverItem(
    @Param('idChecklist', ParseIntPipe) idChecklist: number,
    @Param('tipoItem', new ParseEnumPipe(TipoItemChecklistSede)) tipoItem: TipoItemChecklistSede,
    @Body() dto: ResolverItemChecklistDto,
    @CurrentUser() user: { id: number },
  ) {
    return this.sedesService.resolverItem(idChecklist, tipoItem, dto, user.id);
  }

  @Patch('checklists/:idChecklist/finalizar')
  @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('CHECKLIST_SEDE_OPERAR')
  @ApiOperation({ summary: 'Finalizar la verificación (no se puede con ítems PENDIENTE)' })
  finalizar(@Param('idChecklist', ParseIntPipe) idChecklist: number, @Body() body: { observaciones?: string }) {
    return this.sedesService.finalizarChecklist(idChecklist, body.observaciones);
  }

  @Patch('checklists/:idChecklist/anular')
  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('CHECKLIST_SEDE_ANULAR')
  @ApiOperation({ summary: 'Anular la verificación (motivo obligatorio)' })
  anular(@Param('idChecklist', ParseIntPipe) idChecklist: number, @Body() body: { motivo: string }) {
    return this.sedesService.anularChecklist(idChecklist, body.motivo);
  }
}