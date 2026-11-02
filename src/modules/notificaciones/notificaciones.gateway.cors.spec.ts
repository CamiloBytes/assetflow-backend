import { GATEWAY_OPTIONS } from '@nestjs/websockets/constants';
import { NotificacionesGateway } from './notificaciones.gateway';

type Origen = (origen: string | undefined, responder: (e: Error | null, ok?: boolean) => void) => void;

function permitido(origen: string | undefined): boolean | undefined {
  const { cors } = Reflect.getMetadata(GATEWAY_OPTIONS, NotificacionesGateway) as { cors: { origin: Origen } };
  let resultado: boolean | undefined;
  cors.origin(origen, (_error, ok) => (resultado = ok));
  return resultado;
}

describe('CORS del gateway de notificaciones', () => {
  const original = process.env.CORS_ORIGIN;
  beforeEach(() => (process.env.CORS_ORIGIN = 'https://app.aqi.com, http://localhost:3000'));
  afterAll(() => {
    if (original === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = original;
  });

  it('acepta solo los orígenes de CORS_ORIGIN', () => {
    expect(permitido('https://app.aqi.com')).toBe(true);
    expect(permitido('http://localhost:3000/')).toBe(true);
    expect(permitido('https://otro.aqi.com')).toBe(false);
    expect(permitido('null')).toBe(false);
  });

  it('acepta clientes que no mandan Origin (no son navegadores)', () => {
    expect(permitido(undefined)).toBe(true);
  });

  it('con CORS_ORIGIN vacío rechaza todo origen de navegador', () => {
    process.env.CORS_ORIGIN = '';
    expect(permitido('https://app.aqi.com')).toBe(false);
  });
});
