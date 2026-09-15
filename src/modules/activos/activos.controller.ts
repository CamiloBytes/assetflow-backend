import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { EstadoActivo } from '@prisma/client';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { ActivosService } from './activos.service';
import { CreateActivoDto } from './dto/create-activo.dto';
import { CreateLoteActivosDto } from './dto/create-lote-activos.dto';
import { ImportarHistoricoDto } from './dto/importar-historico.dto';
import { ExcelHistoricoActivosService } from './importers/excel-historico.service';

@Controller({ path: 'activos', version: '1' })
export class ActivosController {
  constructor(
    private readonly activosService: ActivosService,
    private readonly excelHistoricoService: ExcelHistoricoActivosService,
  ) {}

  // Todos los roles autenticados pueden consultar (técnicos necesitan ver inventario disponible)
  @Get()
  findAll(@Query('estado') estado?: EstadoActivo, @Query('idCategoriaActivo') idCategoriaActivo?: string) {
    return this.activosService.findAll({
      estado,
      idCategoriaActivo: idCategoriaActivo ? Number(idCategoriaActivo) : undefined,
    });
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.activosService.findOne(id);
  }

  // Solo el Administrador de Activos de TI puede dar de alta activos individuales
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  create(@Body() dto: CreateActivoDto, @CurrentUser() user: AuthenticatedUser) {
    return this.activosService.create(dto, user.id);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Post('lote')
  createLote(@Body() dto: CreateLoteActivosDto, @CurrentUser() user: AuthenticatedUser) {
    return this.activosService.createLote(dto, user.id);
  }

  // Carga histórica desde el Excel de asignaciones/devoluciones (una sola vez, al arrancar la Etapa 1).
  // NOTA DE SEGURIDAD: filePath debe apuntar a un archivo ya subido a una carpeta controlada por el
  // backend (ej: /uploads/historicos), nunca a una ruta arbitraria del cliente. Si expones esto por
  // multipart/form-data, valida extensión (.xlsx), tamaño máximo y escanea el archivo antes de leerlo.
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Post('carga-historica')
  importarHistorico(@Body() dto: ImportarHistoricoDto) {
    return this.excelHistoricoService.importar(dto.filePath, dto.idCategoriaActivo);
  }
}
