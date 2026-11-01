import type { Request, Response } from 'express';
import { crearVerificadorOrigen } from './origen-permitido.middleware';

function ejecutar(
  verificador: ReturnType<typeof crearVerificadorOrigen>,
  req: { method: string; path?: string; origin?: string; host?: string },
) {
  const next = jest.fn();
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  verificador(
    { method: req.method, path: req.path ?? '/api/v1/solicitudes', headers: { origin: req.origin, host: req.host } } as unknown as Request,
    { status } as unknown as Response,
    next,
  );
  return { pasa: next.mock.calls.length === 1, status, json };
}

describe('crearVerificadorOrigen', () => {
  const verificador = crearVerificadorOrigen(['https://app.aqi.com', 'http://localhost:3000/']);

  it('deja pasar las lecturas aunque el origen sea ajeno', () => {
    expect(ejecutar(verificador, { method: 'GET', origin: 'https://malo.com' }).pasa).toBe(true);
    expect(ejecutar(verificador, { method: 'OPTIONS', origin: 'https://malo.com' }).pasa).toBe(true);
  });

  it('rechaza una mutación desde un origen no permitido', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const r = ejecutar(verificador, { method, origin: 'https://malo.com' });
      expect(r.pasa).toBe(false);
      expect(r.status).toHaveBeenCalledWith(403);
    }
  });

  it('rechaza el origen "null" (iframes con sandbox, redirecciones opacas)', () => {
    expect(ejecutar(verificador, { method: 'POST', origin: 'null' }).pasa).toBe(false);
  });

  it('rechaza un subdominio hermano que no está en la lista', () => {
    expect(ejecutar(verificador, { method: 'POST', origin: 'https://otro.aqi.com' }).pasa).toBe(false);
  });

  it('acepta los orígenes del frontend, sin importar mayúsculas ni barra final', () => {
    expect(ejecutar(verificador, { method: 'POST', origin: 'https://app.aqi.com' }).pasa).toBe(true);
    expect(ejecutar(verificador, { method: 'POST', origin: 'HTTPS://APP.AQI.COM/' }).pasa).toBe(true);
    expect(ejecutar(verificador, { method: 'PATCH', origin: 'http://localhost:3000' }).pasa).toBe(true);
  });

  it('acepta el propio host (same-origin)', () => {
    expect(ejecutar(verificador, { method: 'POST', origin: 'http://192.168.94.37:3001', host: '192.168.94.37:3001' }).pasa).toBe(true);
  });

  it('sin Origin (curl, scripts) deja pasar', () => {
    expect(ejecutar(verificador, { method: 'POST' }).pasa).toBe(true);
  });

  it('exime el callback SAML, que llega con el Origin del IdP', () => {
    expect(ejecutar(verificador, { method: 'POST', path: '/api/v1/auth/saml/callback', origin: 'https://login.microsoftonline.com' }).pasa).toBe(true);
    expect(ejecutar(verificador, { method: 'POST', path: '/api/v1/auth/login', origin: 'https://login.microsoftonline.com' }).pasa).toBe(false);
  });

  it('sin orígenes configurados rechaza cualquier mutación de navegador', () => {
    expect(ejecutar(crearVerificadorOrigen([]), { method: 'POST', origin: 'https://app.aqi.com' }).pasa).toBe(false);
  });
});
