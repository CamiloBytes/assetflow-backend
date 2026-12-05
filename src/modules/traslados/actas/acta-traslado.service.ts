import { ConflictException, Injectable } from '@nestjs/common';
import { EstadoTraslado } from '@prisma/client';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { PdfBuilderService } from '../../actas-generador/pdf/pdf-builder.service';
import { TrasladosService } from '../traslados.service';
import { entradaProvisional } from './acta-traslado.snapshot';
import { FirmasFijasService } from './firmas-fijas.service';
import { definirActaTraslado, CODIGO_FORMATO } from './acta-traslado.layout';
import { leerActaTraslado } from './acta-traslado.validacion';

export type EtapaActa = 'SALIDA' | 'ENTRADA';
const SIN_DATOS = 'Este traslado se registró antes del formato FA-F-22 y no conserva los datos del acta (vigilante, propiedad o elementos). No se completan de forma retroactiva.';
const seguro = (t: string) => t.replace(/[^A-Za-z0-9._-]+/g, '_');

/** Genera al vuelo el PDF FA-F-22 de una etapa del traslado. No escribe archivos ni registra nada en el módulo de actas. */
@Injectable()
export class ActaTrasladoService {
  constructor(private readonly traslados: TrasladosService, private readonly firmas: FirmasFijasService, private readonly pdf: PdfBuilderService) {}

  async generar(id: number, etapa: EtapaActa, user: AuthenticatedUser): Promise<{ buffer: Buffer; nombreArchivo: string }> {
    // 404 si el usuario no puede leer el traslado (misma regla que GET /traslados/:id).
    const t = await this.traslados.obtenerCompleto(id, user);
    const salida = etapa === 'SALIDA';
    // Ambas actas se pueden imprimir desde que se autoriza la salida (la sede origen las imprime juntas);
    // la entrada no espera a la recepción.
    const salioYa = !!t.fechaSalida && (t.estado === EstadoTraslado.EN_TRANSITO || t.estado === EstadoTraslado.RECIBIDO);
    if (!salioYa) throw new ConflictException('Las actas estarán disponibles cuando se autorice la salida del traslado.');

    const guardadaSalida = leerActaTraslado(t.actaSalida, 'SALIDA');
    const recibido = t.estado === EstadoTraslado.RECIBIDO && !!t.fechaRecepcion && !!t.actaEntrada;
    const acta = salida ? guardadaSalida : recibido
      ? leerActaTraslado(t.actaEntrada, 'ENTRADA')
      : guardadaSalida && entradaProvisional(guardadaSalida);
    if (!acta) throw new ConflictException(SIN_DATOS);

    const firmas = await this.firmas.cargar();
    const fechaActa = guardadaSalida?.fechaActa;
    const nombreVigilante = !salida && fechaActa ? guardadaSalida?.vigilanteEntradaPrevisto ?? acta.nombreVigilante : acta.nombreVigilante;
    const buffer = await this.pdf.renderizarABuffer(definirActaTraslado({ ...acta, fechaActa, nombreVigilante }, firmas, t.codigoOperacion));
    const sede = salida ? acta.sedeOrigen.codigo : acta.sedeDestino.codigo;
    return { buffer, nombreArchivo: `${CODIGO_FORMATO}-${etapa}-${seguro(sede)}-${seguro(t.codigoOperacion)}.pdf` };
  }
}
