import express from 'express';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpsGuard } from './https.guard';

const ctx = (req: object, type = 'http') =>
  ({ getType: () => type, switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;
const guard = (env: Record<string, string>) =>
  new HttpsGuard({ get: (k: string) => env[k] } as unknown as ConfigService);
const req = (secure: boolean, ip: string, headers: Record<string, string> = {}) => ({ secure, headers, method: 'POST', path: '/api/v1/auth/login', socket: { remoteAddress: ip } });

describe('HttpsGuard', () => {
  const prod = { NODE_ENV: 'production' };

  it('acepta HTTPS (req.secure, cuando el proxy de confianza envía X-Forwarded-Proto: https)', () => {
    expect(guard(prod).canActivate(ctx(req(true, '127.0.0.1', { 'x-forwarded-proto': 'https' })))).toBe(true);
  });

  it('rechaza HTTP plano desde un cliente remoto', () => {
    expect(() => guard(prod).canActivate(ctx(req(false, '203.0.113.9')))).toThrow(ForbiddenException);
  });

  it('rechaza a un cliente remoto que finge HTTPS con la cabecera (el proxy no es de confianza)', () => {
    expect(() => guard(prod).canActivate(ctx(req(false, '203.0.113.9', { 'x-forwarded-proto': 'https' })))).toThrow(ForbiddenException);
  });

  it('rechaza HTTP que llegó a través del proxy', () => {
    expect(() => guard(prod).canActivate(ctx(req(false, '127.0.0.1', { 'x-forwarded-proto': 'http' })))).toThrow(ForbiddenException);
  });

  it('solo permite el healthcheck local por HTTP, no login ni refresh', () => {
    for (const ip of ['127.0.0.1', '::1']) {
      expect(guard(prod).canActivate(ctx({ ...req(false, ip), method: 'GET', path: '/api/v1/health' }))).toBe(true);
      for (const path of ['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/activos']) {
        expect(() => guard(prod).canActivate(ctx({ ...req(false, ip), path }))).toThrow(ForbiddenException);
      }
    }
  });
  it('health remoto o reenviado tampoco evade HTTPS', () => {
    expect(() => guard(prod).canActivate(ctx({ ...req(false, '10.0.0.1'), method: 'GET', path: '/api/v1/health' }))).toThrow(ForbiddenException);
    expect(() => guard(prod).canActivate(ctx({ ...req(false, '127.0.0.1', { forwarded: 'proto=http' }), method: 'GET', path: '/api/v1/health' }))).toThrow(ForbiddenException);
  });
  it.each(['http://assetflow.atlanticqi.com:3000/', 'null', 'malformado'])('rechaza origen inseguro aun con transporte HTTPS: %s', origin => {
    expect(() => guard(prod).canActivate(ctx(req(true, '127.0.0.1', { origin })))).toThrow(ForbiddenException);
  });
  it('acepta origen HTTPS sobre transporte seguro', () => {
    expect(guard(prod).canActivate(ctx(req(true, '127.0.0.1', { origin: 'https://assetflow.atlanticqi.com' })))).toBe(true);
  });

  it('no exige HTTPS fuera de producción salvo REQUIRE_HTTPS=true', () => {
    expect(guard({ NODE_ENV: 'development' }).canActivate(ctx(req(false, '10.0.0.5')))).toBe(true);
    expect(() => guard({ NODE_ENV: 'development', REQUIRE_HTTPS: 'true' }).canActivate(ctx(req(false, '10.0.0.5')))).toThrow(ForbiddenException);
  });

  it('no permite apagar HTTPS en producción', () => {
    expect(() => guard({ ...prod, REQUIRE_HTTPS: 'false' }).canActivate(ctx(req(false, '203.0.113.9')))).toThrow(ForbiddenException);
  });

  it('ignora contextos que no son HTTP (WebSocket lo cubre el proxy)', () => {
    expect(guard(prod).canActivate(ctx({}, 'ws'))).toBe(true);
  });
});


describe('HttpsGuard con resolución real de Express', () => {
  function peticion(ip: string, proto: string) {
    const app = express(); app.set('trust proxy', 'loopback');
    return Object.assign(Object.create(app.request), { app, method: 'POST', url: '/api/v1/auth/login', headers: { 'x-forwarded-proto': proto }, socket: { remoteAddress: ip, encrypted: false } });
  }
  it('un cliente remoto no puede fingir TLS enviando X-Forwarded-Proto', () => {
    const request = peticion('203.0.113.10', 'https'); expect(request.secure).toBe(false);
    expect(() => guard({ NODE_ENV: 'production' }).canActivate(ctx(request))).toThrow(ForbiddenException);
  });
  it('acepta HTTPS reenviado por el proxy loopback confiable', () => {
    const request = peticion('127.0.0.1', 'https'); expect(request.secure).toBe(true);
    expect(guard({ NODE_ENV: 'production' }).canActivate(ctx(request))).toBe(true);
  });
  it('el proxy debe acreditar HTTPS, HTTP reenviado se rechaza', () => {
    expect(() => guard({ NODE_ENV: 'production' }).canActivate(ctx(peticion('127.0.0.1', 'http')))).toThrow(ForbiddenException);
  });
});
