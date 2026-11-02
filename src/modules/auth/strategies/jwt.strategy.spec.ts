import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { PrismaService } from '../../../prisma/prisma.service';
import { ACCESS_TOKEN_COOKIE } from '../cookies.util';
import { JwtStrategy } from './jwt.strategy';

// passport-jwt guarda el extractor en una propiedad interna; es la forma de probarlo sin levantar express.
function extractor(): (req: Request) => string | null {
  const estrategia = new JwtStrategy(
    { get: () => 'x'.repeat(40) } as unknown as ConfigService,
    {} as unknown as PrismaService,
  );
  return (estrategia as unknown as { _jwtFromRequest: (req: Request) => string | null })._jwtFromRequest;
}

describe('JwtStrategy: de dónde toma el token', () => {
  it('lo toma de la cookie de sesión', () => {
    const req = { cookies: { [ACCESS_TOKEN_COOKIE]: 'token-cookie' }, headers: {} } as unknown as Request;
    expect(extractor()(req)).toBe('token-cookie');
  });

  it('ignora el header Authorization: Bearer', () => {
    const req = { cookies: {}, headers: { authorization: 'Bearer token-header' } } as unknown as Request;
    expect(extractor()(req)).toBeNull();
  });

  it('si vienen las dos, solo cuenta la cookie', () => {
    const req = {
      cookies: { [ACCESS_TOKEN_COOKIE]: 'token-cookie' },
      headers: { authorization: 'Bearer token-header' },
    } as unknown as Request;
    expect(extractor()(req)).toBe('token-cookie');
  });
});
