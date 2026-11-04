import { TipoDispositivo, validarPlacaDispositivo } from './categorias-activo.constant';

describe('validarPlacaDispositivo', () => {
  it('acepta EC-Y + 5 dígitos para YubiKey', () => {
    expect(validarPlacaDispositivo(TipoDispositivo.YUBIKEY, 'EC-Y00001')).toBeNull();
  });

  it.each(['EC-Y0001', 'EC-Y000001', 'ec-y00001', 'AQ-001', 'EC-X00001'])('rechaza %s para YubiKey', (placa) => {
    expect(validarPlacaDispositivo(TipoDispositivo.YUBIKEY, placa)).toMatch(/EC-Y00000/);
  });

  it('no impone formato a las diademas', () => {
    expect(validarPlacaDispositivo(TipoDispositivo.DIADEMA, 'cualquier-cosa')).toBeNull();
  });
});
