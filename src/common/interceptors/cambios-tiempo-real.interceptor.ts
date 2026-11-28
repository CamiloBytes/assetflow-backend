import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { NotificacionesGateway } from '../../modules/notificaciones/notificaciones.gateway';

const METODOS_LECTURA = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Recursos que no generan aviso: sesión/perfil/salud no cambian datos que otros estén viendo, y
 * las reservas y notificaciones ya emiten sus propios eventos. */
const IGNORADOS = new Set(['auth', 'health', 'profile', 'notificaciones', 'reservas-activo']);

/**
 * Qué otras pantallas quedan desactualizadas cuando cambia un recurso. El frontend refresca (vuelve a
 * pedir el GET) todo lo que aparezca en `recursos`. Lo que no esté aquí se limita al recurso y a las
 * estadísticas.
 */
const RELACIONADOS: Record<string, string[]> = {
  traslados: ['dispositivos', 'activos', 'historial-activos', 'estadisticas', 'sedes'],
  asignaciones: ['dispositivos', 'activos', 'empleados', 'actas', 'solicitudes', 'historial-activos', 'estadisticas', 'sedes'],
  'asignaciones-temporales': ['asignaciones', 'dispositivos', 'activos', 'empleados', 'actas', 'historial-activos', 'estadisticas', 'sedes'],
  dispositivos: ['activos', 'historial-activos', 'estadisticas', 'sedes', 'lotes-compras'],
  activos: ['dispositivos', 'historial-activos', 'estadisticas', 'sedes', 'lotes-compras'],
  solicitudes: ['activos', 'dispositivos', 'asignaciones', 'estadisticas', 'historial-activos'],
  'actas-generador': ['actas', 'asignaciones', 'estadisticas'],
  empleados: ['asignaciones', 'estadisticas'],
  'casos-unidad-ajena': ['dispositivos', 'activos', 'asignaciones'],
  'identificaciones-pendientes': ['dispositivos', 'activos', 'asignaciones'],
  'lotes-compras': ['activos', 'dispositivos', 'estadisticas'],
  usuarios: ['roles', 'permisos', 'activos', 'dispositivos', 'estadisticas'],
  permisos: ['roles', 'usuarios', 'activos', 'dispositivos', 'estadisticas'],
};

/** Extrae el recurso de "/api/v1/<recurso>/...": es lo que el frontend ya conoce como ruta base. */
export function recursoDeUrl(url: string): string | null {
  const m = /^\/api\/v\d+\/([^/?#]+)/.exec(url);
  return m ? m[1] : null;
}

/**
 * Aviso de "esto cambió" por WebSocket tras CUALQUIER petición que modifica datos y termina bien
 * (POST/PUT/PATCH/DELETE con 2xx). No envía datos, solo qué recurso cambió: el frontend vuelve a
 * pedir lo que tenga en pantalla, así cada usuario sigue recibiendo solo lo que su rol le permite.
 */
@Injectable()
export class CambiosTiempoRealInterceptor implements NestInterceptor {
  constructor(private readonly gateway: NotificacionesGateway) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    if (METODOS_LECTURA.has(req.method)) return next.handle();

    const recurso = recursoDeUrl(req.originalUrl ?? req.url ?? '');
    if (!recurso || IGNORADOS.has(recurso)) return next.handle();

    return next.handle().pipe(
      tap(() => {
        try {
          this.gateway.emitirCambio(recurso, RELACIONADOS[recurso] ?? ['estadisticas'], req.method, req.user?.id);
        } catch {
          // El tiempo real es un extra: nunca debe fallar una operación que ya se hizo.
        }
      }),
    );
  }
}
