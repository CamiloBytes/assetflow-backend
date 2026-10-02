import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { EstadoActaDocumento, TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CARGO_POR_ROL, RolNombre } from '../../../common/enums/rol.enum';
import { construirActaCargaTemporal } from '../generators/diadema/entrega-temporal-masiva.builder';
import { PdfBuilderService } from '../pdf/pdf-builder.service';
import { construirNombreActa } from './nombre-archivo.util';
import { StorageService } from './storage.service';

/**
 * Genera el acta AGRUPADA de una CargaTemporal, reutilizando la misma infraestructura de las
 * demás actas (pdfmake, almacenamiento en disco y registro ActaDocumento con estado
 * PROCESANDO/LISTA/ERROR). La firma del formador ya está guardada como archivo (CargaTemporal.
 * rutaFirmaFormador), por eso el acta puede regenerarse sin volver a pedirla.
 */
@Injectable()
export class ActaCargaTemporalService {
  private readonly logger = new Logger(ActaCargaTemporalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pdfBuilderService: PdfBuilderService,
    private readonly storageService: StorageService,
  ) {}

  /** Reserva el ActaDocumento (PROCESANDO), lo asocia a la carga y genera el PDF en segundo plano. */
  async iniciarGeneracion(idCarga: number, usuarioId: number) {
    const carga = await this.prisma.cargaTemporal.findUnique({ where: { id: idCarga } });
    if (!carga) throw new NotFoundException(`No existe la carga temporal id=${idCarga}.`);

    const fecha = carga.createdAt;
    const ultima = await this.prisma.actaDocumento.findFirst({
      where: { tipoActivo: TipoActivoActa.DIADEMA, tipoOperacion: TipoOperacionActa.CARGA_TEMPORAL, consecutivo: carga.codigo },
      orderBy: { version: 'desc' },
    });

    const registro = await this.prisma.actaDocumento.create({
      data: {
        tipoActivo: TipoActivoActa.DIADEMA,
        tipoOperacion: TipoOperacionActa.CARGA_TEMPORAL,
        sede: 'TEMPORAL',
        idRegistro: carga.id,
        fecha,
        consecutivo: carga.codigo,
        version: ultima ? ultima.version + 1 : 1,
        estado: EstadoActaDocumento.PROCESANDO,
        generadoPorUsuario: usuarioId,
        rutaFirmaQuienRecibe: carga.rutaFirmaFormador,
      },
    });
    await this.prisma.cargaTemporal.update({ where: { id: carga.id }, data: { idActaDocumento: registro.id } });

    this.procesar(registro.id, carga.id, fecha, registro.version).catch((err) =>
      this.logger.error(`Fallo no controlado generando el acta de la carga id=${carga.id}: ${(err as Error).message}`),
    );
    return registro;
  }

  private async procesar(idActa: number, idCarga: number, fecha: Date, version: number): Promise<void> {
    const directorioTemporal = path.join(this.storageService.raizTemporal(), randomUUID());
    let rutaGuardada: string | null = null;
    try {
      await fs.mkdir(directorioTemporal, { recursive: true });

      const carga = await this.prisma.cargaTemporal.findUniqueOrThrow({
        where: { id: idCarga },
        include: {
          area: true,
          asignaciones: {
            orderBy: { id: 'asc' },
            select: { identificacionPersonaTemporal: true, nombrePersonaTemporal: true, activo: { select: { numeroActivo: true } } },
          },
        },
      });
      const usuario = await this.prisma.usuarioSistema.findUniqueOrThrow({ where: { id: carga.idUsuario }, include: { rol: true } });

      const rutaFirma = this.storageService.resolverRutaAbsoluta(carga.rutaFirmaFormador);
      const firmaBuffer = await fs.readFile(rutaFirma);
      const extension = carga.rutaFirmaFormador.toLowerCase().endsWith('.png') ? 'png' : 'jpg';

      const doc = construirActaCargaTemporal({
        codigoCarga: carga.codigo,
        fecha,
        campana: carga.area.nombre,
        formador: { nombre: carga.nombreFormador, documento: carga.cedulaFormador },
        entrega: {
          nombre: usuario.nombre || usuario.email,
          documento: usuario.documento || 'No identificado',
          cargo: CARGO_POR_ROL[usuario.rol.nombre as RolNombre] ?? usuario.rol.nombre,
        },
        filas: carga.asignaciones.map((a) => ({
          documento: a.identificacionPersonaTemporal ?? '',
          nombre: a.nombrePersonaTemporal ?? '',
          placa: a.activo.numeroActivo,
        })),
        firmaFormador: { buffer: firmaBuffer, extension },
      });

      const buffer = await this.pdfBuilderService.renderizarABuffer(doc);
      const rutaTemporal = path.join(directorioTemporal, 'acta.pdf');
      await fs.writeFile(rutaTemporal, buffer);

      const nombreArchivo = construirNombreActa({
        tipoActivo: TipoActivoActa.DIADEMA,
        tipoOperacion: TipoOperacionActa.CARGA_TEMPORAL,
        consecutivo: carga.codigo,
        fecha,
        version,
      });
      const { rutaRelativa, tamanoBytes } = await this.storageService.guardarActa(rutaTemporal, fecha, nombreArchivo, true);
      rutaGuardada = rutaRelativa;

      await this.prisma.actaDocumento.update({
        where: { id: idActa },
        data: {
          estado: EstadoActaDocumento.LISTA,
          mensajeError: null,
          nombreArchivo,
          rutaArchivo: rutaRelativa,
          archivoMimeType: 'application/pdf',
          archivoTamanoBytes: tamanoBytes,
        },
      });
    } catch (err) {
      if (rutaGuardada) await this.storageService.eliminar(rutaGuardada);
      const mensaje = err instanceof Error ? err.message : 'Error desconocido generando el acta.';
      this.logger.error(`Error generando el acta id=${idActa} de la carga id=${idCarga}: ${mensaje}`);
      await this.prisma.actaDocumento
        .update({ where: { id: idActa }, data: { estado: EstadoActaDocumento.ERROR, mensajeError: mensaje } })
        .catch(() => undefined);
    } finally {
      await fs.rm(directorioTemporal, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
