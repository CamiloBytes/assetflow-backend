import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { createReadStream } from 'fs';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { GenerarActaDto } from './dto/generar-acta.dto';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { ListarActasQueryDto } from './dto/listar-actas.query.dto';
import { ActasGeneradorService } from './services/actas-generador.service';

// Servicio independiente de generación de actas PDF (por tipo de activo). No reemplaza ni
// modifica el módulo "actas" existente (que registra Acta ligada a Asignacion); este consecutivo
// y este registro (ActaDocumento) son propios de este servicio.
@Controller({ path: 'actas-generador', version: '1' })
export class ActasGeneradorController {
  constructor(private readonly actasGeneradorService: ActasGeneradorService) {}

  // Listado de todas las actas: capacidad ACTAS_LISTAR (por defecto solo ADMIN_ACTIVOS_TI).
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTAS_LISTAR')
  @Get()
  listar(@Query() q: ListarActasQueryDto) {
    return this.actasGeneradorService.listar({
      ...q,
      desde: q.desde ? new Date(q.desde) : undefined,
      hasta: q.hasta ? new Date(q.hasta) : undefined,
    });
  }

  // Nombres de las actas de un colaborador.
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('ACTAS_LISTAR')
  @Get('colaborador/:documento')
  nombresPorColaborador(@Param('documento') documento: string, @Query() q: PaginacionQueryDto) {
    if (!/^[A-Za-z0-9._-]{1,40}$/.test(documento)) throw new BadRequestException('Documento inválido.');
    return this.actasGeneradorService.nombresPorDocumento(documento, q);
  }

  // Responde de inmediato (no espera la conversión a PDF, que puede tardar ~20s): el registro
  // queda en estado "PROCESANDO" y el cliente hace polling a GET :id/estado hasta que quede
  // "LISTA" (o "ERROR").
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II)
  @Permiso('ACTAS_GENERAR')
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) // cada acta lanza un render de PDF en segundo plano
  @Post('generar')
  generar(@Body() dto: GenerarActaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.actasGeneradorService.generarActa(dto, user.id);
  }

  // Mismo nivel de acceso que la generación, porque el acta es el mismo documento sensible.
  // El rol INVITADO queda fuera a propósito: solo tiene acceso de consulta a los endpoints sin
  // restricción de rol.
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II)
  @Permiso('ACTAS_GENERAR')
  @Get(':id/estado')
  estado(@Param('id', ParseIntPipe) id: number) {
    return this.actasGeneradorService.obtenerEstado(id);
  }

  // Lectura de solo el archivo ya generado (no vuelve a generar nada). Falla con 409 si el acta
  // todavía está en PROCESANDO o terminó en ERROR (ver :id/estado).
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II)
  @Permiso('ACTAS_GENERAR')
  @Get(':id/archivo')
  async descargarArchivo(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    // El cliente solo manda el id del acta; la ruta sale de la BD y se resuelve contra
    // ACTAS_STORAGE_PATH (con validación anti path traversal). Nunca se expone el árbol de
    // archivos del servidor ni se acepta una ruta enviada por el cliente.
    const { ruta, nombreArchivo, mimeType, tamanoBytes } = await this.actasGeneradorService.obtenerArchivo(id);
    res.set({
      'Content-Type': mimeType,
      'Content-Disposition': `inline; filename="${nombreArchivo}"`,
      ...(tamanoBytes ? { 'Content-Length': String(tamanoBytes) } : {}),
    });
    return new StreamableFile(createReadStream(ruta));
  }
}
