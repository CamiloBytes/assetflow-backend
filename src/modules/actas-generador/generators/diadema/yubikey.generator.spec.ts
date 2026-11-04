import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { EntregaDiademaGenerator } from './entrega-diadema.generator';
import { EntregaYubikeyGenerator } from './entrega-yubikey.generator';
import { RetornoYubikeyGenerator } from './retorno-yubikey.generator';

describe('Generadores de acta YubiKey', () => {
  it('declaran tipoActivo YUBIKEY con la operación correcta', () => {
    expect(new EntregaYubikeyGenerator().tipoActivo).toBe(TipoActivoActa.YUBIKEY);
    expect(new EntregaYubikeyGenerator().tipoOperacion).toBe(TipoOperacionActa.ASIGNACION);
    expect(new RetornoYubikeyGenerator().tipoActivo).toBe(TipoActivoActa.YUBIKEY);
    expect(new RetornoYubikeyGenerator().tipoOperacion).toBe(TipoOperacionActa.DEVOLUCION);
  });

  it('las diademas siguen en DIADEMA', () => {
    expect(new EntregaDiademaGenerator().tipoActivo).toBe(TipoActivoActa.DIADEMA);
  });
});
