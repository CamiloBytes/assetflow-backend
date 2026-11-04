import { Injectable } from '@nestjs/common';
import { TipoActivoActa } from '@prisma/client';
import { RetornoDiademaGenerator } from './retorno-diadema.generator';

/** Misma acta que las diademas; solo cambia el tipo de acta y el texto de ELEMENTO. */
@Injectable()
export class RetornoYubikeyGenerator extends RetornoDiademaGenerator {
  override readonly tipoActivo: TipoActivoActa = TipoActivoActa.YUBIKEY;
  protected override readonly etiquetaElemento: string = 'YUBIKEY';
}
