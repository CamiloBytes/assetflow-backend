import { Injectable } from '@nestjs/common';
import { TipoActivoActa } from '@prisma/client';
import { EntregaDiademaGenerator } from './entrega-diadema.generator';

/** Misma acta que las diademas; solo cambia el tipo de acta y el texto de ELEMENTO. */
@Injectable()
export class EntregaYubikeyGenerator extends EntregaDiademaGenerator {
  override readonly tipoActivo: TipoActivoActa = TipoActivoActa.YUBIKEY;
  protected override readonly etiquetaElemento: string = 'YUBIKEY';
}
