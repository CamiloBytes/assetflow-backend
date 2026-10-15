import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { PrismaService } from '../../prisma/prisma.service';

function crearServicio(usuario: unknown) {
  const prisma = {
    usuarioSistema: { findUnique: jest.fn().mockResolvedValue(usuario), update: jest.fn() },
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
      data: { intentosFallidos: 3 },
    });
  });
});