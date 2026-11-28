import { Throttle } from '@nestjs/throttler';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { limitesSubidaExcel } from '../../common/utils/validar-xlsx.util';
import { CargaMasivaTemporalesService } from './carga-masiva-temporales.service';
import { generarExcelErrores, generarPlantillaCargaMasiva } from './carga-masiva-excel.util';
import { ConfirmarCargaMasivaDto, DatosGeneralesCargaDto, DescargarErroresDto, ListarCargasDto } from './dto/carga-masiva.dto';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ROLES_OPERATIVOS = [RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI] as const;

@ApiTags('Asignaciones temporales - carga masiva')
@Controller({ path: 'asignaciones-temporales/carga-masiva', version: '1' })
export class AsignacionesTemporalesController {
  constructor(private readonly cargaMasivaService: CargaMasivaTemporalesService) {}

  @Roles(...ROLES_OPERATIVOS)
  @Permiso('ASIGNACIONES_TEMPORALES_GESTIONAR')
  @Get('plantilla')
  @ApiOperation({ summary: 'Descarga la plantilla Excel (Documento, Nombre, Placa activo)' })
  plantilla(@Res({ passthrough: true }) res: Response) {
    res.set({
      'Content-Type': MIME_XLSX,
      'Content-Disposition': 'attachment; filename="plantilla-asignaciones-temporales.xlsx"',
    });
    return new StreamableFile(generarPlantillaCargaMasiva());
  }

  @Roles(...ROLES_OPERATIVOS)
  @Permiso('ASIGNACIONES_TEMPORALES_GESTIONAR')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('validar')
  @ApiOperation({ summary: 'Valida el Excel completo y devuelve la previsualización (no guarda nada)' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('archivo', {
      limits: limitesSubidaExcel(5 * 1024 * 1024),
      fileFilter: (_req, file, callback) => {
        if (!/\.xlsx$/i.test(file.originalname) || file.mimetype !== MIME_XLSX) {
          callback(new BadRequestException('El archivo debe ser un Excel (.xlsx).'), false);
          return;
        }
        callback(null, true);
      },
    }),
  )
  validar(@UploadedFile() archivo: Express.Multer.File | undefined, @Body() dto: DatosGeneralesCargaDto, @CurrentUser() user: AuthenticatedUser) {
    if (!archivo) throw new BadRequestException('Debes adjuntar el archivo Excel en el campo "archivo".');
    return this.cargaMasivaService.validar(archivo.buffer, dto, archivo.originalname, user.id);
  }

  @Roles(...ROLES_OPERATIVOS)
  @Permiso('ASIGNACIONES_TEMPORALES_GESTIONAR')
  @Post('errores')
  @ApiOperation({ summary: 'Descarga un Excel con las filas rechazadas y el motivo' })
  errores(@Body() dto: DescargarErroresDto, @Res({ passthrough: true }) res: Response) {
    res.set({
      'Content-Type': MIME_XLSX,
      'Content-Disposition': 'attachment; filename="registros-rechazados.xlsx"',
    });
    return new StreamableFile(generarExcelErrores(dto.filas));
  }

  @Roles(...ROLES_OPERATIVOS)
  @Permiso('ASIGNACIONES_TEMPORALES_GESTIONAR')
  @Post('confirmar')
  @ApiOperation({ summary: 'Crea la carga (asignaciones temporales + historial, en una transacción) y genera un acta IT-F-44 por asesor' })
  confirmar(@Body() dto: ConfirmarCargaMasivaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.cargaMasivaService.confirmar(dto, user.id);
  }

  @Roles(...ROLES_OPERATIVOS, RolNombre.ADMIN_SISTEMA)
  @Permiso('ASIGNACIONES_TEMPORALES_VER')
  @Get()
  @ApiOperation({ summary: 'Lista las cargas (agrupadas por campaña y formador)' })
  listar(@Query() dto: ListarCargasDto) {
    return this.cargaMasivaService.listar(dto);
  }

  @Roles(...ROLES_OPERATIVOS, RolNombre.ADMIN_SISTEMA)
  @Permiso('ASIGNACIONES_TEMPORALES_VER')
  @Get(':id')
  @ApiOperation({ summary: 'Detalle de una carga con todas sus asignaciones' })
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.cargaMasivaService.obtener(id);
  }
}
