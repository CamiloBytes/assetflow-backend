import { BadRequestException } from '@nestjs/common';
import { EstadoActivo, Prisma, TipoMovimiento } from '@prisma/client';

export interface ParamsReplaqueteo {
  idActivo: number;
  placaActual: string;
  estadoActual: EstadoActivo;
  /** La placa que entregó el área: una nueva, o la misma que ya tiene la unidad. */
  placa: string;
  usuarioId: number;
  idSolicitud?: number;
  motivo?: string;
  /**
   * Presente cuando el replaqueteo ocurre DENTRO de una devolución: en ese momento la unidad
   * todavía figura ASIGNADA (el movimiento la está cerrando), así que no se aplica la guarda de
   * "no replaquetear una unidad asignada".
   */
  desdeDevolucion?: { tipoMovimiento: TipoMovimiento; codigoOperacion: string | null };
}

/**
 * Aplica un replaqueteo: la unidad queda DISPONIBLE con `placa`. Es la ÚNICA implementación y la
 * comparten la aprobación de una Solicitud REPLAQUETEO, el atajo del administrador en una
 * devolución (`PATCH /asignaciones/:id/replaquetear`) y el replaqueteo inmediato de `devolver()`.
 *
 * Siempre es la MISMA fila (misma unidad física, conserva su historial). Si estaba DADO_DE_BAJA se
 * reactiva: es la única vía que revierte una baja, y solo la llama quien tiene autoridad (ver
 * `ROLES_PLACA`/el @Roles del endpoint) y deja rastro completo en el historial.
 */
export async function aplicarReplaqueteoEnFila(tx: Prisma.TransactionClient, p: ParamsReplaqueteo): Promise<void> {
  if (!p.desdeDevolucion && p.estadoActual === EstadoActivo.ASIGNADO) {
    throw new BadRequestException('El activo está asignado a un empleado: no se puede replaquetear mientras lo tenga.');
  }

  const cambiaPlaca = p.placa !== p.placaActual;
  if (cambiaPlaca) {
    const enUso = await tx.activo.findUnique({ where: { numeroActivo: p.placa } });
    if (enUso) throw new BadRequestException(`La placa "${p.placa}" ya está en uso por otro activo.`);
  }

  const estadoDisponible = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });
  await tx.activo.update({
    where: { id: p.idActivo },
    data: { idEstado: estadoDisponible.id, ...(cambiaPlaca ? { numeroActivo: p.placa } : {}) },
  });

  await tx.historialActivo.create({
    data: {
      idActivo: p.idActivo,
      idUsuario: p.usuarioId,
      accion: 'REPLAQUETEO',
      ...(p.desdeDevolucion
        ? { tipoMovimiento: p.desdeDevolucion.tipoMovimiento, codigoOperacion: p.desdeDevolucion.codigoOperacion }
        : {}),
      detalles: {
        idSolicitud: p.idSolicitud ?? null,
        placaAnterior: p.placaActual,
        placaNueva: p.placa,
        conservaPlaca: !cambiaPlaca,
        reactivadaDeBaja: p.estadoActual === EstadoActivo.DADO_DE_BAJA,
        ...(p.desdeDevolucion ? { codigoOperacion: p.desdeDevolucion.codigoOperacion } : {}),
        ...(p.motivo ? { motivo: p.motivo } : {}),
      },
    },
  });
}
