import { InventarioAccesoService } from '../permisos/inventario-acceso.service';
import { Throttle } from '@nestjs/throttler';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiQuery, ApiConsumes } from '@nestjs/swagger';
import { EstadoActivo } from '@prisma/client';
import type { Response } from 'express';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { TipoDispositivo } from '../../common/constants/categorias-activo.constant';
import { DiademasService } from './diademas.service';
import { CargaHistoricaService } from './carga-historica/carga-historica.service';
import { CorregirActivoDto } from '../activos/dto/corregir-activo.dto';
import { CreateDiademaDto } from './dto/create-diadema.dto';
import { CreateLoteDiademasDto } from './dto/create-lote-diademas.dto';
import { IniciarCargaHistoricaDto } from './dto/iniciar-carga-historica.dto';
import { ImportarLoteExcelDto } from './dto/importar-lote-excel.dto';
import { ReaparicionDiademaDto } from './dto/reaparicion-diadema.dto';
import { limitesSubidaExcel } from '../../common/utils/validar-xlsx.util';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Dispositivos (diademas y YubiKey)')
@Controller({ path: 'dispositivos', version: '1' })
export class DiademasController {
  constructor(
    private readonly diademasService: DiademasService,
    private readonly cargaHistoricaService: CargaHistoricaService,
    private readonly acceso: InventarioAccesoService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar diademas (inventario)' })
  @ApiQuery({ name: 'tipoDispositivo', required: false, enum: TipoDispositivo, description: 'DIADEMA (por defecto) o YUBIKEY' })
  @ApiQuery({ name: 'estado', required: false, enum: EstadoActivo })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'idSede', required: false, type: Number, description: 'Solo diademas de esta sede (id de GET /sedes)' })
  @ApiQuery({ name: 'sinSede', required: false, type: Boolean, description: 'true = solo diademas que aún no tienen sede' })
  @ApiQuery({ name: 'custodio', required: false, type: String, description: 'Busca por nombre o identificación del custodio ACTUAL (asignación abierta), no por historial' })
  @ApiQuery({ name: 'idArea', required: false, type: Number, description: 'Solo unidades cuyo custodio ACTUAL pertenece a esta campaña/área (id de GET /areas)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async findAll(
    @Query('tipoDispositivo', new ParseEnumPipe(TipoDispositivo, { optional: true })) tipoDispositivo?: TipoDispositivo,
    @Query('estado') estado?: EstadoActivo,
    @Query('q') q?: string,
    @Query('custodio') custodio?: string,
    @Query('idArea') idArea?: string,
    @Query('idSede') idSede?: string,
    @Query('sinSede') sinSede?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.diademasService.findAll({
      tipoDispositivo,
      estado,
      q,
      custodio,
      idArea: idArea ? Number(idArea) || undefined : undefined,
      idSede: idSede ? Number(idSede) || undefined : undefined,
      sinSede: sinSede === 'true' ? true : undefined,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    }, await this.acceso.filtro(user!));
  }

  @Get('disponibles')
  @ApiOperation({ summary: 'Diademas disponibles para asignar (marca las bloqueadas temporalmente por otro técnico)' })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'idSede', required: false, type: Number, description: 'Solo diademas de esta sede (id de GET /sedes)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'tipoDispositivo', required: false, enum: TipoDispositivo })
  async findDisponibles(
    @Query('tipoDispositivo', new ParseEnumPipe(TipoDispositivo, { optional: true })) tipoDispositivo?: TipoDispositivo,
    @Query('q') q?: string,
    @Query('idSede') idSede?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.diademasService.findDisponibles(
      q,
      page ? parseInt(page, 10) : undefined,
      limit ? parseInt(limit, 10) : undefined,
      idSede ? Number(idSede) || undefined : undefined,
      tipoDispositivo,
      user?.id,
      await this.acceso.filtro(user!),
    );
  }

  @Get('estadisticas')
  @ApiOperation({ summary: 'Estadísticas de diademas' })
  @ApiQuery({ name: 'tipoDispositivo', required: false, enum: TipoDispositivo })
  async estadisticas(@Query('tipoDispositivo', new ParseEnumPipe(TipoDispositivo, { optional: true })) tipoDispositivo?: TipoDispositivo, @CurrentUser() user?: AuthenticatedUser) {
    return this.diademasService.estadisticas(tipoDispositivo, await this.acceso.filtro(user!));
  }

  // Debe ir ANTES de ":id" para evitar conflicto de ruta.
  @Get('plantilla')
  @ApiOperation({ summary: 'Descargar la plantilla oficial de Excel para carga masiva de diademas' })
  descargarPlantilla(@Res({ passthrough: true }) res: Response): StreamableFile {
    res.set({
      'Content-Type': MIME_XLSX,
      'Content-Disposition': 'attachment; filename="plantilla-carga-diademas.xlsx"',
    });
    return new StreamableFile(this.diademasService.generarPlantillaExcel());
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener diadema por ID' })
  async findOne(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) {
    return this.diademasService.findOne(id, await this.acceso.filtro(user));
  }

  // --- Alta de diademas (antes vivía en /activos; ver diademas.service.ts) ---

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('DISPOSITIVOS_CREAR')
  @Post()
  @ApiOperation({ summary: 'Dar de alta una diadema individual' })
  create(@Body() dto: CreateDiademaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.diademasService.create(dto, user.id);
  }

  // Corregir placa, serial o valor de una diadema (errores de digitación). No cambia estado ni tipo.
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTIVOS_EDITAR')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Patch(':id')
  @ApiOperation({ summary: 'Corregir placa, serial o valor de una diadema' })
  corregir(@Param('id', ParseIntPipe) id: number, @Body() dto: CorregirActivoDto, @CurrentUser() user: AuthenticatedUser) {
    return this.diademasService.corregir(id, dto, user.id);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('DISPOSITIVOS_CREAR')
  @Post('lote')
  @ApiOperation({ summary: 'Dar de alta un lote de diademas (compra formal)' })
  createLote(@Body() dto: CreateLoteDiademasDto, @CurrentUser() user: AuthenticatedUser) {
    return this.diademasService.createLote(dto, user.id);
  }

  // Carga histórica (conciliación ASIGNACION<->RETORNO de los Excel viejos). ASÍNCRONA: responde
  // de inmediato con el registro EN_ESPERA y el trabajo corre en segundo plano; el frontend hace
  // polling a GET /dispositivos/carga-historica/:id (ver CargaHistoricaService).
  @Roles(RolNombre.ADMIN_SISTEMA)
  @Permiso('DISPOSITIVOS_CARGA_HISTORICA')
  @Throttle({ default: { limit: 3, ttl: 60_000 } }) // inflar y conciliar un Excel de 30MB es lo más caro de la API
  @Post('carga-historica')
  @ApiOperation({ summary: 'Iniciar la carga histórica de diademas desde un Excel (async, devuelve el id para polling)' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('archivo', {
      limits: limitesSubidaExcel(30 * 1024 * 1024), // 30MB: los Excel históricos traen varias sedes
      fileFilter: (_req, file, callback) => {
        const extensionValida = /\.(xlsx|xlsm)$/i.test(file.originalname);
        if (!extensionValida) {
          callback(new BadRequestException('El archivo debe ser un Excel (.xlsx o .xlsm).'), false);
          return;
        }
        callback(null, true);
      },
    }),
  )
  iniciarCargaHistorica(
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @Body() dto: IniciarCargaHistoricaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!archivo) {
      throw new BadRequestException('Debes adjuntar el archivo Excel en el campo "archivo".');
    }
    return this.cargaHistoricaService.iniciar(
      { nombre: archivo.originalname, buffer: archivo.buffer },
      dto.lote ?? 1,
      user.id,
    );
  }

  // Debe ir ANTES de ":id" para evitar conflicto de ruta.
  @Roles(RolNombre.ADMIN_SISTEMA)
  @Permiso('DISPOSITIVOS_CARGA_HISTORICA')
  @Get('carga-historica/:id')
  @ApiOperation({ summary: 'Estado de una carga histórica (polling hasta CARGADO/ERROR)' })
  estadoCargaHistorica(@Param('id', ParseIntPipe) id: number) {
    return this.cargaHistoricaService.obtenerEstado(id);
  }

  // --- Carga masiva de inventario NUEVO (multipart, el archivo lo sube el propio frontend) ---

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('DISPOSITIVOS_IMPORTAR')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('importar')
  @ApiOperation({ summary: 'Carga masiva de diademas nuevas desde un Excel (crea el lote automáticamente)' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('archivo', {
      limits: limitesSubidaExcel(5 * 1024 * 1024), // 5MB
      fileFilter: (_req, file, callback) => {
        const extensionValida = /\.xlsx$/i.test(file.originalname);
        if (!extensionValida || file.mimetype !== MIME_XLSX) {
          callback(new BadRequestException('El archivo debe ser un Excel (.xlsx).'), false);
          return;
        }
        callback(null, true);
      },
    }),
  )
  importarLoteExcel(
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @Body() dto: ImportarLoteExcelDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!archivo) {
      throw new BadRequestException('Debes adjuntar el archivo Excel en el campo "archivo".');
    }
    return this.diademasService.importarLoteExcel(archivo.buffer, dto, user.id);
  }

  // --- Ciclo de vida de devoluciones: reaparición de una unidad ya dada de baja ---

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('DISPOSITIVOS_REPORTAR_REAPARICION')
  @Post(':id/reaparicion')
  @ApiOperation({ summary: 'Registrar la reaparición física de una diadema ya dada de baja' })
  reaparicion(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReaparicionDiademaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.diademasService.reaparicion(id, dto, user.id, user.rol as RolNombre);
  }
}
