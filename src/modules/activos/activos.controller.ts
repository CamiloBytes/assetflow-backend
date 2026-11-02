import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { EstadoActivo } from '@prisma/client';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CATEGORIA_DIADEMA_ID } from '../../common/constants/categorias-activo.constant';
import { ActivosService, FiltrosActivo } from './activos.service';
import { CorregirActivoDto } from './dto/corregir-activo.dto';
import { CreateActivoDto } from './dto/create-activo.dto';
import { CreateLoteActivosDto } from './dto/create-lote-activos.dto';
import { ImportarHistoricoDto } from './dto/importar-historico.dto';
import { AvailableAssetsDto } from './dto/available-assets.dto';
import { ExcelHistoricoActivosService } from './importers/excel-historico.service';

@ApiTags('Activos')
@Controller({ path: 'activos', version: '1' })
export class ActivosController {
  constructor(
    private readonly activosService: ActivosService,
    private readonly excelHistoricoService: ExcelHistoricoActivosService,
  ) {}

  // Todos los roles autenticados pueden consultar (técnicos necesitan ver inventario disponible)
  @Get()
  findAll(
    @Query('estado') estado?: EstadoActivo,
    @Query('idCategoriaActivo') idCategoriaActivo?: string,
    @Query('idTipoActivo') idTipoActivo?: string,
    @Query('identificadorPadre') identificadorPadre?: string,
    @Query('marca') marca?: string,
    @Query('modelo') modelo?: string,
    @Query('idLoteCompra') idLoteCompra?: string,
    @Query('idLoteCarga') idLoteCarga?: string,
    @Query('idSede') idSede?: string,
    @Query('sinSede') sinSede?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.activosService.findAll(
      this.parsearFiltros({ estado, idCategoriaActivo, idTipoActivo, identificadorPadre, marca, modelo, idLoteCompra, idLoteCarga, idSede, sinSede, q }),
      { page: page ? Number(page) || undefined : undefined, limit: limit ? Number(limit) || undefined : undefined },
    );
  }

  // Debe ir ANTES de ":id" (si no, Nest intentaría parsear "estadisticas" como el id numérico).
  @Get('estadisticas')
  @ApiOperation({ summary: 'Estadísticas del dashboard de activos' })
  @ApiResponse({ status: 200, description: 'Estadísticas calculadas desde la base de datos' })
  estadisticas(
    @Query('agruparPor') agruparPor?: 'estado' | 'tipoActivo',
    @Query('estado') estado?: EstadoActivo,
    @Query('idCategoriaActivo') idCategoriaActivo?: string,
    @Query('idTipoActivo') idTipoActivo?: string,
    @Query('identificadorPadre') identificadorPadre?: string,
    @Query('marca') marca?: string,
    @Query('modelo') modelo?: string,
    @Query('idLoteCompra') idLoteCompra?: string,
    @Query('idLoteCarga') idLoteCarga?: string,
    @Query('idSede') idSede?: string,
    @Query('sinSede') sinSede?: string,
    @Query('q') q?: string,
  ) {
    return this.activosService.estadisticas(
      this.parsearFiltros({ estado, idCategoriaActivo, idTipoActivo, identificadorPadre, marca, modelo, idLoteCompra, idLoteCarga, idSede, sinSede, q }),
      agruparPor === 'tipoActivo' ? 'tipoActivo' : 'estado',
    );
  }

  // Debe ir ANTES de ":id" para evitar conflicto de ruta.
  @Get('disponibles')
  @ApiOperation({ summary: 'Activos disponibles para asignación (paginados)' })
  @ApiResponse({ status: 200, description: 'Lista paginada de activos con estado DISPONIBLE' })
  findDisponibles(@Query() dto: AvailableAssetsDto) {
    return this.activosService.findDisponibles(dto);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.activosService.findOne(id);
  }

  // Solo el Administrador de Activos de TI puede dar de alta activos individuales.
  // Diademas tiene su propio POST /diademas: se rechaza aquí para que no exista doble puerta
  // de entrada al mismo inventario (ver CATEGORIA_DIADEMA_ID).
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTIVOS_CREAR')
  @Post()
  create(@Body() dto: CreateActivoDto, @CurrentUser() user: AuthenticatedUser) {
    this.rechazarSiEsDiadema(dto.idCategoriaActivo, '/diademas');
    return this.activosService.create(dto, user.id);
  }

  // Corregir errores de digitación (placa, serial, valor). Todos los roles operativos; INVITADO
  // queda fuera por el techo del catálogo. Las diademas se corrigen en PATCH /diademas/:id.
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II)
  @Permiso('ACTIVOS_EDITAR')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Patch(':id')
  corregir(@Param('id', ParseIntPipe) id: number, @Body() dto: CorregirActivoDto, @CurrentUser() user: AuthenticatedUser) {
    return this.activosService.corregir(id, dto, user.id, { excluirCategoria: CATEGORIA_DIADEMA_ID });
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTIVOS_CREAR')
  @Post('lote')
  createLote(@Body() dto: CreateLoteActivosDto, @CurrentUser() user: AuthenticatedUser) {
    this.rechazarSiEsDiadema(dto.idCategoriaActivo, '/diademas/lote');
    return this.activosService.createLote(dto, user.id);
  }

  // Carga histórica desde el Excel de asignaciones/devoluciones (una sola vez, al arrancar la Etapa 1).
  // NOTA DE SEGURIDAD: filePath debe apuntar a un archivo ya subido a una carpeta controlada por el
  // backend (ej: /uploads/historicos), nunca a una ruta arbitraria del cliente. Si expones esto por
  // multipart/form-data, valida extensión (.xlsx), tamaño máximo y escanea el archivo antes de leerlo.
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('carga-historica')
  importarHistorico(@Body() dto: ImportarHistoricoDto) {
    this.rechazarSiEsDiadema(dto.idCategoriaActivo, '/diademas/carga-historica');
    return this.excelHistoricoService.importar(dto.filePath, dto.idCategoriaActivo, dto.idSede);
  }

  private rechazarSiEsDiadema(idCategoriaActivo: number, endpointSugerido: string): void {
    if (idCategoriaActivo === CATEGORIA_DIADEMA_ID) {
      throw new BadRequestException(`Las diademas se gestionan desde ${endpointSugerido}, no desde /activos.`);
    }
  }

  private parsearFiltros(raw: {
    estado?: EstadoActivo;
    idCategoriaActivo?: string;
    idTipoActivo?: string;
    identificadorPadre?: string;
    marca?: string;
    modelo?: string;
    idLoteCompra?: string;
    idLoteCarga?: string;
    idSede?: string;
    sinSede?: string;
    q?: string;
  }): FiltrosActivo {
    return {
      estado: raw.estado,
      idCategoriaActivo: raw.idCategoriaActivo ? Number(raw.idCategoriaActivo) : undefined,
      idTipoActivo: raw.idTipoActivo ? Number(raw.idTipoActivo) : undefined,
      identificadorPadre: raw.identificadorPadre,
      marca: raw.marca,
      modelo: raw.modelo,
      idLoteCompra: raw.idLoteCompra ? Number(raw.idLoteCompra) : undefined,
      idLoteCarga: raw.idLoteCarga ? Number(raw.idLoteCarga) : undefined,
      idSede: raw.idSede ? Number(raw.idSede) || undefined : undefined,
      sinSede: raw.sinSede === 'true' ? true : undefined,
      q: raw.q,
    };
  }
}
