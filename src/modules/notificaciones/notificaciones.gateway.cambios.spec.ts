import { NotificacionesGateway } from './notificaciones.gateway';

describe('NotificacionesGateway.emitirCambio', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('junta una ráfaga del mismo recurso en un solo aviso', () => {
    const emit = jest.fn();
    const gateway = new NotificacionesGateway({} as any, {} as any, {} as any);
    (gateway as any).server = { to: jest.fn(() => ({ emit })) };

    gateway.emitirCambio('activos', ['estadisticas'], 'POST', 1);
    gateway.emitirCambio('activos', ['sedes'], 'POST', 1);
    gateway.emitirCambio('activos', [], 'PATCH', 1);
    expect(emit).not.toHaveBeenCalled();

    jest.advanceTimersByTime(400);
    expect(emit).toHaveBeenCalledTimes(1);
    const [evento, payload] = emit.mock.calls[0];
    expect(evento).toBe('datos:actualizado');
    expect(payload.recursos).toEqual(expect.arrayContaining(['activos', 'estadisticas', 'sedes']));
  });
});
