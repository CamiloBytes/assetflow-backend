import { InventarioAccesoService } from '../permisos/inventario-acceso.service';
import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { EstadoActivo } from '@prisma/client';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CATEGORIA_DIADEMA_ID, NOMBRES_CATEGORIAS_DISPOSITIVO } from '../../common/constants/categorias-activo.constant';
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
    private readonly acceso: InventarioAccesoService,
  ) {}

  // Todos los roles autenticados pueden consultar (técnicos necesitan ver inventario disponible)
  @Get()
  async findAll(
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
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.activosService.findAll(
      this.parsearFiltros({ estado, idCategoriaActivo, idTipoActivo, identificadorPadre, marca, modelo, idLoteCompra, idLoteCarga, idSede, sinSede, q }),
      { page: page ? Number(page) || undefined : undefined, limit: limit ? Number(limit) || undefined : undefined },
      await this.acceso.filtro(user!),
    );
  }

  // Debe ir ANTES de ":id" (si no, Nest intentaría parsear "estadisticas" como el id numérico).
  @Get('estadisticas')
  @ApiOperation({ summary: 'Estadísticas del dashboard de activos' })
  @ApiResponse({ status: 200, description: 'Estadísticas calculadas desde la base de datos' })
  async estadisticas(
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
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.activosService.estadisticas(
      this.parsearFiltros({ estado, idCategoriaActivo, idTipoActivo, identificadorPadre, marca, modelo, idLoteCompra, idLoteCarga, idSede, sinSede, q }),
      agruparPor === 'tipoActivo' ? 'tipoActivo' : 'estado',
      await this.acceso.filtro(user!),
    );
  }

  // Debe ir ANTES de ":id" para evitar conflicto de ruta.
  @Get('disponibles')
  @ApiOperation({ summary: 'Activos disponibles para asignación (paginados)' })
  @ApiResponse({ status: 200, description: 'Lista paginada de activos con estado DISPONIBLE' })
  async findDisponibles(@Query() dto: AvailableAssetsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.activosService.findDisponibles(dto, await this.acceso.filtro(user));
  }

  @Get(':id')
  async findOne(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) {
    return this.activosService.findOne(id, await this.acceso.filtro(user));
  }

  // Solo el Administrador de Activos de TI puede dar de alta activos individuales.
  // Diademas tiene su propio POST /dispositivos: se rechaza aquí para que no exista doble puerta
  // de entrada al mismo inventario (ver CATEGORIA_DIADEMA_ID).
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTIVOS_CREAR')
  @Post()
  async create(@Body() dto: CreateActivoDto, @CurrentUser() user: AuthenticatedUser) {
    await this.activosService.rechazarSiEsDispositivo(dto.idCategoriaActivo, '/dispositivos');
    return this.activosService.create(dto, user.id);
  }

  // Corregir errores de digitación (placa, serial, valor). Solo ADMIN_SISTEMA y ADMIN_ACTIVOS_TI;
  // los técnicos (N1 y N2) no corrigen datos del inventario. Las diademas se corrigen en PATCH /dispositivos/:id.
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTIVOS_EDITAR')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Patch(':id')
  corregir(@Param('id', ParseIntPipe) id: number, @Body() dto: CorregirActivoDto, @CurrentUser() user: AuthenticatedUser) {
    return this.activosService.corregir(id, dto, user.id, { excluirCategoria: CATEGORIA_DIADEMA_ID, excluirNombresCategoria: NOMBRES_CATEGORIAS_DISPOSITIVO });
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTIVOS_CREAR')
  @Post('lote')
  async createLote(@Body() dto: CreateLoteActivosDto, @CurrentUser() user: AuthenticatedUser) {
    await this.activosService.rechazarSiEsDispositivo(dto.idCategoriaActivo, '/dispositivos/lote');
    return this.activosService.createLote(dto, user.id);
  }

  // Carga histórica desde el Excel de asignaciones/devoluciones (una sola vez, al arrancar la Etapa 1).
  // NOTA DE SEGURIDAD: filePath debe apuntar a un archivo ya subido a una carpeta controlada por el
  // backend (ej: /uploads/historicos), nunca a una ruta arbitraria del cliente. Si expones esto por
  // multipart/form-data, valida extensión (.xlsx), tamaño máximo y escanea el archivo antes de leerlo.
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('carga-historica')
  async importarHistorico(@Body() dto: ImportarHistoricoDto) {
    await this.activosService.rechazarSiEsDispositivo(dto.idCategoriaActivo, '/dispositivos/carga-historica');
    return this.excelHistoricoService.importar(dto.filePath, dto.idCategoriaActivo, dto.idSede);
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
