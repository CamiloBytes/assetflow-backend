import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { PrismaService } from '../../prisma/prisma.service';

// `compare` real pero observable, y compartido con auth.service (que importa bcrypt por su cuenta).
jest.mock('bcrypt', () => {
  const real = jest.requireActual('bcrypt');
  return { ...real, compare: jest.fn(real.compare) };
});

function crearServicio(usuario: unknown) {
  // `update` simula el incremento atómico: devuelve el contador ya incrementado.
  const intentos = { valor: (usuario as { intentosFallidos?: number } | null)?.intentosFallidos ?? 0 };
  const prisma = {
    usuarioSistema: {
      findUnique: jest.fn().mockResolvedValue(usuario),
      update: jest.fn().mockImplementation(async ({ data }) => {
        if (typeof data?.intentosFallidos === 'number') intentos.valor = data.intentosFallidos;
        if (data?.intentosFallidos?.increment) intentos.valor += data.intentosFallidos.increment;
        return { intentosFallidos: intentos.valor };
      }),
    },
  } as unknown as PrismaService;
  const jwt = {} as never;
  const config = {} as ConfigService;
  return { service: new AuthService(prisma, jwt, config, { localHabilitado: () => true } as never), prisma };
}

describe('AuthService.login', () => {
  it('rechaza con un mensaje genérico cuando el email no existe', async () => {
    const { service } = crearServicio(null);

    await expect(service.login('nadie@aqi.com', 'cualquiera')).rejects.toThrow(
      new UnauthorizedException('Credenciales inválidas'),
    );
  });

  it('gasta un bcrypt real cuando el email no existe, para no delatarlo por tiempo', async () => {
    const hash = await bcrypt.hash('la-correcta', 10);
    const existente = {
      id: 7,
      email: 'x@aqi.com',
      estado: true,
      passwordHash: hash,
      intentosFallidos: 0,
      bloqueadoHasta: null,
    };

    const inexistente = Date.now();
    await expect(crearServicio(null).service.login('nadie@aqi.com', 'cualquiera')).rejects.toThrow();
    const msInexistente = Date.now() - inexistente;

    const existenteT0 = Date.now();
    await expect(crearServicio(existente).service.login('x@aqi.com', 'la-incorrecta')).rejects.toThrow();
    const msExistente = Date.now() - existenteT0;

    // Si el usuario no existiera y no se comparara nada, su respuesta sería ~100x más rápida que
    // la de un login con contraseña incorrecta: enumeración de cuentas sin tocar el mensaje.
    // El margen es amplio a propósito para que el test no sea intermitente por ruido de CI.
    expect(msInexistente).toBeGreaterThan(msExistente * 0.5);
  });

  it('no actualiza el contador de intentos cuando el usuario no existe', async () => {
    const { service, prisma } = crearServicio(null);

    await expect(service.login('nadie@aqi.com', 'cualquiera')).rejects.toThrow();

    expect(prisma.usuarioSistema.update).not.toHaveBeenCalled();
  });

  it('no filtra el mismo mensaje en cuenta desactivada que en contraseña incorrecta', async () => {
    const inactivo = { id: 1, email: 'x@aqi.com', estado: false, passwordHash: 'x' };
    const { service } = crearServicio(inactivo);

    await expect(service.login('x@aqi.com', 'cualquiera')).rejects.toThrow(
      new UnauthorizedException('Credenciales inválidas'),
    );
  });

  it('cuenta el intento fallido cuando el usuario existe y la contraseña no coincide', async () => {
    const hash = await bcrypt.hash('la-correcta', 10);
    const usuario = { id: 7, email: 'x@aqi.com', estado: true, passwordHash: hash, intentosFallidos: 2, bloqueadoHasta: null };
    const { service, prisma } = crearServicio(usuario);

    await expect(service.login('x@aqi.com', 'la-incorrecta')).rejects.toThrow(
      new UnauthorizedException('Credenciales inválidas'),
    );

    expect(prisma.usuarioSistema.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { intentosFallidos: { increment: 1 } },
      select: { intentosFallidos: true },
    });
    // Aún no llega al máximo: no se bloquea.
    expect(prisma.usuarioSistema.update).toHaveBeenCalledTimes(1);
  });

  it('bloquea la cuenta al llegar al máximo de intentos fallidos', async () => {
    const hash = await bcrypt.hash('la-correcta', 10);
    const usuario = { id: 7, email: 'x@aqi.com', estado: true, passwordHash: hash, intentosFallidos: 4, bloqueadoHasta: null };
    const { service, prisma } = crearServicio(usuario);

    await expect(service.login('x@aqi.com', 'la-incorrecta', '10.0.0.5')).rejects.toThrow(UnauthorizedException);

    expect(prisma.usuarioSistema.update).toHaveBeenLastCalledWith({
      where: { id: 7 },
      data: { bloqueadoHasta: expect.any(Date) },
    });
  });

  describe('cuenta bloqueada', () => {
    const bloqueada = async () => ({
      id: 7,
      email: 'x@aqi.com',
      estado: true,
      passwordHash: await bcrypt.hash('la-correcta', 10),
      intentosFallidos: 5,
      bloqueadoHasta: new Date(Date.now() + 10 * 60_000),
    });

    it('responde igual que una contraseña errónea, aunque la contraseña sea la correcta', async () => {
      const { service, prisma } = crearServicio(await bloqueada());

      await expect(service.login('x@aqi.com', 'la-correcta')).rejects.toThrow(
        new UnauthorizedException('Credenciales inválidas'),
      );
      await expect(service.login('x@aqi.com', 'la-incorrecta')).rejects.toThrow(
        new UnauthorizedException('Credenciales inválidas'),
      );
      // Y no cuenta más intentos mientras está bloqueada.
      expect(prisma.usuarioSistema.update).not.toHaveBeenCalled();
    });

    it('gasta un bcrypt real, para que el tiempo no la distinga de una contraseña errónea', async () => {
      const compare = bcrypt.compare as unknown as jest.Mock;
      const { service } = crearServicio(await bloqueada());
      compare.mockClear();

      await expect(service.login('x@aqi.com', 'cualquiera')).rejects.toThrow();

      expect(compare).toHaveBeenCalledTimes(1);
    });
  });

  it('cuando el bloqueo venció, reinicia el contador y un solo fallo no vuelve a bloquear', async () => {
    const hash = await bcrypt.hash('la-correcta', 10);
    const usuario = {
      id: 7,
      email: 'x@aqi.com',
      estado: true,
      passwordHash: hash,
      intentosFallidos: 5,
      bloqueadoHasta: new Date(Date.now() - 1000),
    };
    const { service, prisma } = crearServicio(usuario);

    await expect(service.login('x@aqi.com', 'la-incorrecta')).rejects.toThrow(UnauthorizedException);

    const llamadas = (prisma.usuarioSistema.update as jest.Mock).mock.calls.map(([a]) => a.data);
    expect(llamadas[0]).toEqual({ intentosFallidos: 0, bloqueadoHasta: null });
    expect(llamadas.some((d) => d.bloqueadoHasta instanceof Date)).toBe(false);
  });
});