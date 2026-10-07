import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

/**
 * Consecutivo de operación: MOV-AAAA-NNNNNN.
 *
 * Agrupa todo lo que ocurre dentro de una misma operación (movimiento + acta + historial +
 * checklist) para poder reconstruirla entera desde cualquier punto. En un CAMBIO es lo que
 * permite saber que la devolución de la unidad A y la entrega de la unidad B son un solo hecho y
 * no dos movimientos sueltos — el requisito explícito de no tratar un cambio como "devolución +
 * entrega" independientes sin relación.
 *
 * Mismo patrón ya probado en CargaTemporal (TMP-AAAA-NNNN): advisory lock de transacción +
 * secuencia por año. El lock es lo que lo hace seguro; sin él, dos operaciones simultáneas leen
 * la misma secuencia y emiten el mismo código.
 *
 * La secuencia vive en su propia tabla (ConsecutivoOperacion) y NO se deriva con un MAX + regex
 * sobre el texto de los códigos ya emitidos: un solo código mal escrito haría fallar el ::int y
 * dejaría el sistema sin poder emitir operaciones.
 *
 * El código es opaco y único para siempre: se imprime en actas ya generadas, así que nunca se
 * reutiliza ni se modifica aunque se deshaga una operación.
 */
@Injectable()
export class ConsecutivoOperacionService {
  /** Clave del advisory lock. Distinta de la de cargas_temporales a propósito. */
  private static readonly LOCK_CONSECUTIVO = 'consecutivos_operaciones';

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Emite el siguiente código DENTRO de la transacción del llamador.
   *
   * Recibe el `tx` y no usa `this.prisma` a propósito: si leyera el consecutivo por la conexión
   * principal, el valor quedaría fuera de la transacción y, si el llamador revierte después, la
   * secuencia se habría consumido y dejaría un hueco silencioso en la numeración.
   */
  async generarParaTx(tx: Prisma.TransactionClient, fecha: Date = new Date()): Promise<string> {
    // Serializa a los quepidan código a la vez; el que llega segundo espera aquí.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ConsecutivoOperacionService.LOCK_CONSECUTIVO}))`;

    const anio = fecha.getFullYear();

    // upsert atómico: si el año aún no tiene fila, la crea con secuencia 1; si ya existe,
    // incrementa. El `increment` del WHERE evita el lost update de dos transacciones concurrentes
    // que leyeran la misma fila (aunque el advisory lock ya lo serializa, no depender de un solo
    // mecanismo deja el servicio correcto si mañana se llama desde otro path).
    const fila = await tx.consecutivoOperacion.upsert({
      where: { anio },
      create: { anio, secuencia: 1 },
      update: { secuencia: { increment: 1 } },
      select: { secuencia: true },
    });

    return `MOV-${anio}-${String(fila.secuencia).padStart(6, '0')}`;
  }

  /**
   * Versión fuera de transacción, para operaciones que no agrupan nada (asignación simple).
   * Comparte la misma numeración con generarParaTx().
   */
  async generar(fecha: Date = new Date()): Promise<string> {
    return this.prisma.$transaction((tx: Prisma.TransactionClient) => this.generarParaTx(tx, fecha));
  }
}