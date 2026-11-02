import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from './auth.service';
import { huellaRefreshToken, refreshTokenCoincide } from './refresh-token.util';

const SECRET_ACCESS = 'a'.repeat(40);
const SECRET_REFRESH = 'r'.repeat(40);

function firmar(jwt: JwtService, iat: number) {
  return jwt.sign(
    { sub: 7, email: 'ana@empresa.com', rol: 'TECNICO', iat },
    { secret: SECRET_REFRESH, expiresIn: '10m' },
  );
}

describe('huella del refresh token', () => {
  const jwt = new JwtService();
  const ahora = Math.floor(Date.now() / 1000);

  it('dos tokens del mismo usuario comparten los primeros 72 bytes (por eso bcrypt no servía)', async () => {
    const viejo = firmar(jwt, ahora - 60);
    const nuevo = firmar(jwt, ahora);
    expect(viejo).not.toBe(nuevo);
    expect(viejo.slice(0, 72)).toBe(nuevo.slice(0, 72));
    // Demostración del bug original: bcrypt daba por bueno el token nuevo contra el hash del viejo.
    expect(await bcrypt.compare(nuevo, await bcrypt.hash(viejo, 4))).toBe(true);
  });

  it('la huella distingue el token anterior del vigente', () => {
    const viejo = firmar(jwt, ahora - 60);
    const nuevo = firmar(jwt, ahora);
    const guardada = huellaRefreshToken(nuevo);
    expect(refreshTokenCoincide(nuevo, guardada)).toBe(true);
    expect(refreshTokenCoincide(viejo, guardada)).toBe(false);
  });

  it('una huella bcrypt heredada no coincide (obliga a iniciar sesión de nuevo)', async () => {
    const token = firmar(jwt, ahora);
    expect(refreshTokenCoincide(token, await bcrypt.hash(token, 4))).toBe(false);
  });
});

describe('AuthService.refresh', () => {
  const jwt = new JwtService();
  const config = {
    get: (k: string) =>
      ({ JWT_ACCESS_SECRET: SECRET_ACCESS, JWT_REFRESH_SECRET: SECRET_REFRESH, JWT_ACCESS_EXPIRES_IN: '1m', JWT_REFRESH_EXPIRES_IN: '10m' })[k],
  } as unknown as ConfigService;

  function crear() {
    const fila: { id: number; email: string; estado: boolean; refreshTokenHash: string | null; rol: { nombre: string } } = {
      id: 7,
      email: 'ana@empresa.com',
      estado: true,
      refreshTokenHash: null,
      rol: { nombre: 'TECNICO' },
    };
    const prisma = {
      usuarioSistema: {
        findUnique: jest.fn().mockImplementation(async () => ({ ...fila })),
        update: jest.fn().mockImplementation(async ({ data }) => {
          Object.assign(fila, data);
          return fila;
        }),
      },
    } as unknown as PrismaService;
    const service = new AuthService(prisma, jwt, config, { localHabilitado: () => true } as never);
    return { service, fila };
  }

  it('el refresh token usado queda invalidado: solo sirve el último emitido', async () => {
    const { service } = crear();
    const primero = await (service as never as { emitirTokens(i: number, e: string, r: string): Promise<{ refreshToken: string }> }).emitirTokens(7, 'ana@empresa.com', 'TECNICO');

    // jwt usa segundos como iat: se fuerza otro instante para que el segundo token sea distinto.
    jest.useFakeTimers({ now: Date.now() + 5000 });
    const segundo = await service.refresh(primero.refreshToken);
    jest.useRealTimers();

    expect(segundo.refreshToken).not.toBe(primero.refreshToken);
    await expect(service.refresh(primero.refreshToken)).rejects.toThrow(UnauthorizedException);
    await expect(service.refresh(segundo.refreshToken)).resolves.toBeDefined();
  });

  it('tras logout (sin huella guardada) ningún refresh token sirve', async () => {
    const { service, fila } = crear();
    const t = await (service as never as { emitirTokens(i: number, e: string, r: string): Promise<{ refreshToken: string }> }).emitirTokens(7, 'ana@empresa.com', 'TECNICO');
    fila.refreshTokenHash = null;
    await expect(service.refresh(t.refreshToken)).rejects.toThrow(UnauthorizedException);
  });
});
