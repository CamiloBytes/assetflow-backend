import { of, throwError, lastValueFrom } from 'rxjs';
import { CambiosTiempoRealInterceptor, recursoDeUrl } from './cambios-tiempo-real.interceptor';

function ctx(method: string, url: string, tipo = 'http') {
  return {
    getType: () => tipo,
    switchToHttp: () => ({ getRequest: () => ({ method, originalUrl: url, user: { id: 7 } }) }),
  } as any;
}

describe('CambiosTiempoRealInterceptor', () => {
  const gateway = { emitirCambio: jest.fn() };
  const interceptor = new CambiosTiempoRealInterceptor(gateway as any);
  beforeEach(() => gateway.emitirCambio.mockReset());

  it('extrae el recurso de la URL versionada', () => {
    expect(recursoDeUrl('/api/v1/asignaciones/5/cambio?x=1')).toBe('asignaciones');
    expect(recursoDeUrl('/api/v1/asignaciones-temporales/carga-masiva/confirmar')).toBe('asignaciones-temporales');
    expect(recursoDeUrl('/otra/cosa')).toBeNull();
  });

  it('avisa tras una escritura exitosa, con los recursos relacionados', async () => {
    await lastValueFrom(interceptor.intercept(ctx('POST', '/api/v1/asignaciones'), { handle: () => of('ok') }));
    expect(gateway.emitirCambio).toHaveBeenCalledWith('asignaciones', expect.arrayContaining(['dispositivos', 'estadisticas']), 'POST', 7);
  });

  it('no avisa en lecturas, recursos ignorados ni peticiones que fallan', async () => {
    await lastValueFrom(interceptor.intercept(ctx('GET', '/api/v1/activos'), { handle: () => of(1) }));
    await lastValueFrom(interceptor.intercept(ctx('POST', '/api/v1/auth/login'), { handle: () => of(1) }));
    await expect(
      lastValueFrom(interceptor.intercept(ctx('PATCH', '/api/v1/activos/1'), { handle: () => throwError(() => new Error('400')) })),
    ).rejects.toThrow();
    expect(gateway.emitirCambio).not.toHaveBeenCalled();
  });

  it('un fallo del socket no rompe la respuesta', async () => {
    gateway.emitirCambio.mockImplementation(() => {
      throw new Error('socket');
    });
    await expect(lastValueFrom(interceptor.intercept(ctx('DELETE', '/api/v1/empleados/1'), { handle: () => of('ok') }))).resolves.toBe('ok');
  });
});
