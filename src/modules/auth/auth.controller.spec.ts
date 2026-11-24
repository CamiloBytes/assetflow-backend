import { ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SamlService } from './saml.service';
import type { Request, Response } from 'express';

describe('cookies del login con HTTPS obligatorio', () => {
  it.each([{ NODE_ENV: 'production' }, { NODE_ENV: 'development', REQUIRE_HTTPS: 'true' }])('emite Secure aunque una configuración omitida de validación pida false: %p', async env => {
    const config = { ...env, COOKIE_SECURE: 'false', JWT_ACCESS_EXPIRES_IN: '1m', JWT_REFRESH_EXPIRES_IN: '10m' };
    const controller = new AuthController({ login: jest.fn().mockResolvedValue({ accessToken: 'access', refreshToken: 'refresh' }), decodificarUsuario: jest.fn().mockReturnValue({ id: 1 }) } as unknown as AuthService,
      new ConfigService(config), {} as SamlService);
    const cookie = jest.fn();
    await controller.login({ email: 'test@example.com', password: 'password' }, { ip: '127.0.0.1' } as Request, { cookie } as unknown as Response);
    expect(cookie).toHaveBeenCalledTimes(2);
    for (const llamada of cookie.mock.calls) expect(llamada[2]).toMatchObject({ secure: true, httpOnly: true, sameSite: 'lax' });
  });
});
