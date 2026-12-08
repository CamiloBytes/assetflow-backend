import 'reflect-metadata';
import { validate } from './env.validation';

const BASE = {
  NODE_ENV: 'development',
  PORT: '3000',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/aqi',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
  CORS_ORIGIN: 'http://localhost:5173',
};

const acepta = (extra: Record<string, unknown>) => validate({ ...BASE, ...extra });
const rechaza = (extra: Record<string, unknown>) => {
  expect(() => validate({ ...BASE, ...extra })).toThrow();
};

describe('env.validation', () => {
  describe('BACKEND_BIND_HOST', () => {
    it('escucha solo en loopback por defecto', () => {
      expect(acepta({}).BACKEND_BIND_HOST).toBe('127.0.0.1');
    });

    it('acepta la dirección de red interna que usa la imagen Docker', () => {
      expect(acepta({ BACKEND_BIND_HOST: '0.0.0.0' }).BACKEND_BIND_HOST).toBe('0.0.0.0');
    });

    it.each(['', 'localhost:4000', 'http://127.0.0.1'])('rechaza una dirección inválida %s', valor => {
      rechaza({ BACKEND_BIND_HOST: valor });
    });
  });

  describe('TRUST_PROXY', () => {
    it('es opcional', () => {
      expect(acepta({})).toBeDefined();
    });

    it.each([['1'], ['2'], ['loopback'], ['10.0.0.1'], ['loopback, 10.0.0.0/8'], ['loopback,linklocal,uniquelocal']])(
      'acepta la topología de proxy %s',
      (valor) => {
        expect(acepta({ TRUST_PROXY: valor })).toBeDefined();
      },
    );

    // El caso que da nombre al hallazgo: `trust proxy = true` hace que Express confíe en la
    // cabecera X-Forwarded-For, que el cliente puede falsificar a voluntad, dejando req.ip a su
    // merced y anulando el rate limiting.
    it.each([['true'], ['false'], ['all']])('rechaza el valor peligroso %s', (valor) => {
      rechaza({ TRUST_PROXY: valor });
    });

    it('rechaza una lista con inyectores de shell u otros caracteres', () => {
      rechaza({ TRUST_PROXY: 'loopback; curl evil' });
      rechaza({ TRUST_PROXY: '$(id)' });
    });
  });

  describe('ENABLE_SWAGGER', () => {
    it.each([['true'], ['false']])('acepta el literal %s', (valor) => {
      expect(acepta({ ENABLE_SWAGGER: valor })).toBeDefined();
    });

    it('rechaza otros valores en vez de coercionar a true', () => {
      // Con @IsBoolean() + enableImplicitConversion, "si" se convertía en true y publicaba la API.
      rechaza({ ENABLE_SWAGGER: 'si' });
      rechaza({ ENABLE_SWAGGER: '1' });
      rechaza({ ENABLE_SWAGGER: 'yes' });
    });
  });

  describe('IMPORTES_XLSX_PATH', () => {
    it('es opcional (hay un valor por defecto)', () => {
      expect(acepta({})).toBeDefined();
    });

    it('acepta una ruta absoluta del servidor', () => {
      expect(acepta({ IMPORTES_XLSX_PATH: '/srv/aqi/importaciones' })).toBeDefined();
    });

    it('rechaza una cadena vacía', () => {
      rechaza({ IMPORTES_XLSX_PATH: '' });
    });
  });

  describe('ACTAS_STORAGE_PATH', () => {
    it('sigue siendo obligatoria en producción', () => {
      rechaza({ NODE_ENV: 'production' });
      expect(acepta({ NODE_ENV: 'production', ACTAS_STORAGE_PATH: '/var/lib/aqi/storage', CORS_ORIGIN: 'https://assetflow.atlanticqi.com' })).toBeDefined();
    });
  });
});

describe('producción exige transporte seguro', () => {
  const prod = { NODE_ENV: 'production', ACTAS_STORAGE_PATH: '/var/lib/aqi/storage', CORS_ORIGIN: 'https://assetflow.atlanticqi.com' };
  it('acepta HTTPS y proxy loopback identificado', () => {
    expect(acepta({ ...prod, TRUST_PROXY: 'loopback', COOKIE_SECURE: 'true' })).toBeDefined();
  });
  it.each([
    { CORS_ORIGIN: 'http://assetflow.atlanticqi.com:3000/' },
    { CORS_ORIGIN: 'https://assetflow.atlanticqi.com,http://otro.example' },
    { REQUIRE_HTTPS: 'false' }, { COOKIE_SECURE: 'false' }, { TRUST_PROXY: '1' },
  ])('rechaza configuración insegura %p', cambio => rechaza({ ...prod, ...cambio }));
});
