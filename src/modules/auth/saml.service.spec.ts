import { ConfigService } from '@nestjs/config';
import { SamlService } from './saml.service';

const BASE: Record<string, string> = {
  SAML_ENABLED: 'true',
  SAML_ENTRY_POINT: 'https://idp.example.com/sso',
  SAML_ISSUER: 'aqi-assesflow',
  SAML_CALLBACK_URL: 'https://api.example.com/api/v1/auth/saml/callback',
  SAML_IDP_CERT: 'MIIB',
};

function crear(extra: Record<string, string> = {}) {
  const valores = { ...BASE, ...extra };
  const servicio = new SamlService({ get: (k: string) => valores[k] } as unknown as ConfigService);
  return (servicio as unknown as { saml: { options: Record<string, unknown> } }).saml.options;
}

describe('SamlService: validateInResponseTo', () => {
  it('por defecto exige que la respuesta corresponda a un login iniciado aquí', () => {
    expect(crear().validateInResponseTo).toBe('always');
  });

  it('solo relaja a ifPresent si se pide explícitamente', () => {
    expect(crear({ SAML_VALIDATE_IN_RESPONSE_TO: 'ifPresent' }).validateInResponseTo).toBe('ifPresent');
  });

  it('un valor desconocido no relaja nada', () => {
    expect(crear({ SAML_VALIDATE_IN_RESPONSE_TO: 'never' }).validateInResponseTo).toBe('always');
  });

  it('exige aserción firmada', () => {
    expect(crear().wantAssertionsSigned).toBe(true);
  });
});
