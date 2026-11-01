import type { Socket } from 'socket.io';
import { ACCESS_TOKEN_COOKIE } from '../auth/cookies.util';
import { NotificacionesGateway } from './notificaciones.gateway';

function extraer(handshake: { headers: Record<string, string>; auth?: Record<string, unknown> }): string | null {
  const gateway = new NotificacionesGateway({} as never, {} as never, {} as never);
  return (gateway as unknown as { extraerToken(c: Socket): string | null }).extraerToken({ handshake } as unknown as Socket);
}

describe('NotificacionesGateway: de dónde toma el token', () => {
  it('lo toma de la cookie de sesión del handshake', () => {
    expect(extraer({ headers: { cookie: `otra=1; ${ACCESS_TOKEN_COOKIE}=token%2Bcookie` } })).toBe('token+cookie');
  });

  it('ignora auth.token y el header Authorization', () => {
    expect(extraer({ headers: { authorization: 'Bearer t' }, auth: { token: 't2' } })).toBeNull();
  });
});
