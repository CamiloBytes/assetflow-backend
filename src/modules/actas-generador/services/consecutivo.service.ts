import { Injectable } from '@nestjs/common';

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

/**
 * Genera y valida el consecutivo de las actas: SEDE-DDMMAA-ID.
 * - Sede: se usa exactamente el código recibido (ej. "72" queda "72", NO "072").
 * - Fecha: DDMMYY.
 * - ID: el id real del registro que se recibe, nunca un número aleatorio o secuencial propio.
 * Es el mismo servicio para todos los tipos de activo (diadema, PC, pantalla, ...).
 */
@Injectable()
export class ConsecutivoService {
  generar(sede: string, fecha: Date, idRegistro: number): string {
    const dd = pad2(fecha.getUTCDate());
    const mm = pad2(fecha.getUTCMonth() + 1);
    const yy = pad2(fecha.getUTCFullYear() % 100);
    return `${sede}-${dd}${mm}${yy}-${idRegistro}`;
  }
}
