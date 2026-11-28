/**
 * Traduce el historial técnico de un Activo (accion + detalles JSON crudo, tal como lo escribe
 * cada módulo en HistorialActivo) a una trazabilidad legible para el usuario: qué pasó, con
 * quién, y qué cambió — sin que tenga que interpretar claves técnicas como "idActa" o
 * "clasificacion". Los IDs/JSON originales se conservan aparte para auditoría (ver
 * HistorialActivosService), esto solo construye las etiquetas/descripciones.
 */

type Detalles = Record<string, unknown>;

const ETIQUETAS_ESTADO: Record<string, string> = {
  RESERVADO_TRASLADO: 'Reservado para traslado',
  EN_TRANSITO: 'En tránsito',
  DISPONIBLE: 'Disponible',
  ASIGNADO: 'Asignado',
  EN_GARANTIA: 'En garantía',
  DADO_DE_BAJA: 'Dado de baja',
  EN_REVISION: 'En revisión',
};

function traducirEstado(estado?: string | null): string | undefined {
  if (!estado) return undefined;
  return ETIQUETAS_ESTADO[estado] ?? prettify(estado);
}

const ETIQUETAS_CLASIFICACION: Record<string, string> = {
  DEVOLUCION_OK: 'Sin novedad',
  DANO_FISICO: 'Daño físico atribuible al empleado',
  DESGASTE_USO: 'Desgaste por uso normal',
  DEFECTO: 'Defecto (no clasifica como daño ni desgaste)',
  PERDIDA: 'Pérdida o robo',
  SIN_DEVOLUCION: 'Sin devolución (empleado retirado)',
  DESCUENTO_YA_REALIZADO: 'Descuento ya realizado previamente',
  PENDIENTE_REVISION: 'Pendiente de revisión',
  DIADEMA_DIFERENTE: 'Se recibió una unidad distinta a la asignada',
  SIN_PLACA_CONFIRMADA: 'Sin placa, unidad confirmada por otro medio',
  SIN_PLACA_NO_IDENTIFICADA: 'Sin placa, no se pudo confirmar la unidad',
};

function traducirClasificacion(clasificacion?: unknown): string | undefined {
  if (typeof clasificacion !== 'string') return undefined;
  return ETIQUETAS_CLASIFICACION[clasificacion] ?? prettify(clasificacion);
}

/** "CARGA_MASIVA_EXCEL" -> "Carga masiva excel". Fallback genérico para acciones/orígenes que no
 * están en las tablas de arriba, para que nunca se muestre una clave cruda sin tocar. */
function prettify(valor: string): string {
  const texto = valor.replace(/_/g, ' ').toLowerCase();
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export interface TraduccionAccion {
  etiqueta: string;
  estadoAnterior?: string;
  estadoPosterior?: string;
}

/**
 * Etiqueta legible + estado anterior/posterior (cuando se puede afirmar con certeza, según las
 * transiciones reales que aplica cada flujo — ver AsignacionesService.asignar()/devolver() y
 * ActivosService/DiademasService). Si no hay certeza sobre el estado resultante (ej. una
 * DEVOLUCION cuya clasificación no vino en "detalles") se deja sin definir antes que inventar un
 * dato.
 */
export function traducirAccion(accion: string, detalles: Detalles = {}): TraduccionAccion {
  switch (accion) {
    case 'INGRESO':
      return { etiqueta: 'Ingreso al inventario', estadoPosterior: traducirEstado('DISPONIBLE') };
    case 'ASIGNACION':
      return { etiqueta: 'Entrega (asignación permanente)', estadoAnterior: traducirEstado('DISPONIBLE'), estadoPosterior: traducirEstado('ASIGNADO') };
    case 'ASIGNACION_TEMPORAL':
      return { etiqueta: 'Entrega temporal (formación)', estadoAnterior: traducirEstado('DISPONIBLE'), estadoPosterior: traducirEstado('ASIGNADO') };
    case 'ASIGNACION_APROBADA':
      return { etiqueta: 'Asignación aprobada (temporal → permanente)' };
    case 'ASIGNACION_RECHAZADA':
      return { etiqueta: 'Asignación rechazada', estadoAnterior: traducirEstado('ASIGNADO'), estadoPosterior: traducirEstado('DISPONIBLE') };
    case 'DEVOLUCION': {
      const clasificacion = typeof detalles.clasificacion === 'string' ? detalles.clasificacion : undefined;
      // El estado final lo calcula el backend y queda en detalles.estadoFinal. Las entradas
      // anteriores a ese campo se infieren como siempre: DEVOLUCION_OK -> DISPONIBLE; cualquier
      // otra clasificación (daño, placa distinta, no identificada) -> EN_REVISION.
      const estadoPosterior = typeof detalles.estadoFinal === 'string'
        ? traducirEstado(detalles.estadoFinal)
        : clasificacion ? traducirEstado(clasificacion === 'DEVOLUCION_OK' ? 'DISPONIBLE' : 'EN_REVISION') : undefined;
      return { etiqueta: 'Devolución', estadoAnterior: traducirEstado('ASIGNADO'), estadoPosterior };
    }
    case 'DEVOLUCION_IRREGULAR_EN_REVISION':
      return { etiqueta: 'Devolución en revisión (irregularidad)', estadoAnterior: traducirEstado('ASIGNADO'), estadoPosterior: traducirEstado('EN_REVISION') };
    case 'DEVOLUCION_PENDIENTE_REPLAQUETADO':
      return { etiqueta: 'Devolución pendiente de replaquetado', estadoAnterior: traducirEstado('ASIGNADO'), estadoPosterior: traducirEstado('EN_REVISION') };
    case 'DEVOLUCION_EN_GARANTIA':
      return { etiqueta: 'Devolución por defecto de fabricante (pasa a garantía)', estadoAnterior: traducirEstado('ASIGNADO'), estadoPosterior: traducirEstado('EN_GARANTIA') };
    case 'CAMBIO': {
      // Un cambio deja DOS filas de historial (una por unidad) con el mismo codigoOperacion. La
      // etiqueta dice cuál de las dos es, porque sin eso el usuario ve dos eventos que parecen
      // ajenos entre sí en vez de las dos caras del mismo movimiento.
      const rol = detalles.rolEnElCambio;
      if (rol !== 'ACTIVO_RETIRADO' && rol !== 'ACTIVO_ENTREGADO') {
        // Rol desconocido: se dice que hubo un cambio, pero no se afirma de qué lado está esta
        // fila ni qué estado quedó. Suponerlo sería mostrar una transición que no se verificó.
        return { etiqueta: 'Cambio de unidad' };
      }
      const retirado = rol === 'ACTIVO_RETIRADO';
      const clasificacion = typeof detalles.clasificacion === 'string' ? detalles.clasificacion : undefined;
      const estadoPosterior = retirado
        ? typeof detalles.estadoFinal === 'string'
          ? traducirEstado(detalles.estadoFinal)
          : clasificacion
            ? traducirEstado(clasificacion === 'DEVOLUCION_OK' ? 'DISPONIBLE' : 'EN_REVISION')
            : undefined
        : traducirEstado('ASIGNADO');
      return {
        etiqueta: retirado ? 'Cambio de unidad — unidad retirada' : 'Cambio de unidad — unidad entregada',
        estadoAnterior: retirado ? traducirEstado('ASIGNADO') : traducirEstado('DISPONIBLE'),
        estadoPosterior,
      };
    }
    case 'RECIBIDA_EN_DEVOLUCION_AJENA':
      return { etiqueta: 'Recibida como devolución de otra asignación' };
    case 'REPLAQUETEO':
      return { etiqueta: 'Replaqueteo' };
    case 'REPLAQUETEO_ORIGEN':
      return { etiqueta: 'Replaqueteo (unidad saliente)' };
    case 'REPLAQUETEO_DESTINO':
      return { etiqueta: 'Replaqueteo (unidad entrante)' };
    case 'REAPARICION_BAJA_CONFIRMADA':
      return { etiqueta: 'Reaparición de equipo dado de baja', estadoAnterior: traducirEstado('DADO_DE_BAJA'), estadoPosterior: traducirEstado('DISPONIBLE') };
    case 'DETECCION_CONTRATACION':
      return { etiqueta: 'Detección de contratación del colaborador' };
    case 'ASIGNACION_HISTORICA':
      return { etiqueta: 'Asignación (carga histórica)', estadoPosterior: traducirEstado('ASIGNADO') };
    case 'DEVOLUCION_HISTORICA':
      return { etiqueta: 'Devolución (carga histórica)', estadoPosterior: traducirEstado('DISPONIBLE') };
  }

  if (accion.startsWith('CAMBIO_ESTADO_')) {
    const nuevoEstado = traducirEstado(accion.replace('CAMBIO_ESTADO_', ''));
    return { etiqueta: `Cambio de estado${nuevoEstado ? ` → ${nuevoEstado}` : ''}`, estadoPosterior: nuevoEstado };
  }
  if (accion.startsWith('SOLICITUD_')) {
    return { etiqueta: `Solicitud: ${prettify(accion.replace('SOLICITUD_', ''))}` };
  }
  return { etiqueta: prettify(accion) };
}

export interface ContextoDescripcion {
  colaborador?: { nombre: string; identificacion: string } | null;
  numeroActivoRecibido?: string | null;
}

/** Arma una sola frase legible por evento, usando los nombres/placas ya resueltos por el
 * servicio (contexto) en vez de los IDs crudos de "detalles". */
export function construirDescripcion(accion: string, detalles: Detalles, contexto: ContextoDescripcion): string {
  const colaborador = contexto.colaborador ? `${contexto.colaborador.nombre} (C.C. ${contexto.colaborador.identificacion})` : null;

  switch (accion) {
    case 'INGRESO': {
      const origen = typeof detalles.origen === 'string' ? detalles.origen : undefined;
      const lote = typeof detalles.lote === 'number' || typeof detalles.lote === 'string' ? detalles.lote : undefined;
      const partes = ['Activo dado de alta en el inventario'];
      if (origen) partes.push(`(origen: ${prettify(origen)}${lote != null ? `, lote #${lote}` : ''})`);
      return partes.join(' ') + '.';
    }
    case 'ASIGNACION':
      return colaborador ? `Diadema entregada a ${colaborador}.` : 'Diadema entregada.';
    case 'ASIGNACION_TEMPORAL': {
      const nombreTemporal = typeof detalles.nombrePersonaTemporal === 'string' ? detalles.nombrePersonaTemporal : undefined;
      const codigoCarga = typeof detalles.codigoCarga === 'string' ? detalles.codigoCarga : undefined;
      const nombreResp = typeof detalles.nombreFormador === 'string' ? detalles.nombreFormador : undefined;
      const idResp = typeof detalles.identificacionFormador === 'string' ? detalles.identificacionFormador : undefined;
      const formador = nombreResp ? `${nombreResp}${idResp ? ` (C.C. ${idResp})` : ''}` : undefined;
      return (
        `Entrega temporal para formación${nombreTemporal ? ` de ${nombreTemporal}` : ''}` +
        `${formador ? `, bajo responsabilidad de ${formador}` : ''}${codigoCarga ? ` (carga ${codigoCarga})` : ''}.`
      );
    }
    case 'ASIGNACION_APROBADA':
      return 'La asignación temporal quedó aprobada como permanente.';
    case 'ASIGNACION_RECHAZADA':
      return 'La asignación temporal fue rechazada; el activo vuelve a estar disponible.';
    case 'DEVOLUCION': {
      const clasificacionTexto = traducirClasificacion(detalles.clasificacion) ?? 'sin clasificar';
      const partes = [`Devolución registrada — ${clasificacionTexto}`];
      if (detalles.funcional === false) partes.push('la unidad no quedó funcional');
      if (detalles.placaCoincide === false) {
        partes.push(`se recibió una unidad distinta${contexto.numeroActivoRecibido ? ` (${contexto.numeroActivoRecibido})` : ''}`);
      }
      return partes.join('; ') + '.';
    }
    case 'DEVOLUCION_IRREGULAR_EN_REVISION':
      return 'Devolución con irregularidad: queda en revisión hasta resolver una solicitud.';
    case 'DEVOLUCION_PENDIENTE_REPLAQUETADO':
      return 'La unidad se recibió sin placa visible, con la identidad confirmada y funcional: queda en revisión hasta que ADMIN_ACTIVOS_TI registre la nueva placa.';
    case 'DEVOLUCION_EN_GARANTIA': {
      const falla = typeof detalles.falla === 'string' ? detalles.falla : undefined;
      return `La unidad se devolvió con un defecto declarado como de fabricante y queda en garantía, sin baja ni descuento${falla ? ` (${falla})` : ''}.`;
    }
    case 'CAMBIO': {
      const rol = detalles.rolEnElCambio;
      const placaRetirada = typeof detalles.numeroActivoRetirado === 'string' ? detalles.numeroActivoRetirado : undefined;
      const placaRecibida = contexto.numeroActivoRecibido ?? (typeof detalles.numeroActivoRecibido === 'string' ? detalles.numeroActivoRecibido : undefined);

      if (rol !== 'ACTIVO_RETIRADO' && rol !== 'ACTIVO_ENTREGADO') {
        return 'Participó en un cambio de unidad.';
      }

      if (rol === 'ACTIVO_RETIRADO') {
        const clasificacionTexto = traducirClasificacion(detalles.clasificacion);
        const partes = ['Unidad retirada en un cambio'];
        if (placaRecibida) partes.push(`se recibió ${placaRecibida}${placaRetirada ? ` en lugar de ${placaRetirada}` : ''}`);
        if (clasificacionTexto && detalles.clasificacion !== 'DEVOLUCION_OK') partes.push(`la unidad retirada quedó en revisión: ${clasificacionTexto}`);
        return partes.join('; ') + '.';
      }
      return `Unidad entregada en un cambio${colaborador ? ` a ${colaborador}` : ''}${placaRetirada ? ` en reemplazo de ${placaRetirada}` : ''}.`;
    }
    case 'RECIBIDA_EN_DEVOLUCION_AJENA':
      return `Esta unidad fue recibida físicamente como parte de la devolución de otra asignación${
        contexto.numeroActivoRecibido ? ` (en lugar de ${contexto.numeroActivoRecibido})` : ''
      }.`;
    case 'REPLAQUETEO':
      return 'Se reemplazó la placa/identificador del activo.';
    case 'REPLAQUETEO_ORIGEN': {
      const placaNueva = typeof detalles.placaNueva === 'string' ? detalles.placaNueva : undefined;
      return `Unidad reemplazada por otra con nueva placa${placaNueva ? ` (${placaNueva})` : ''}.`;
    }
    case 'REPLAQUETEO_DESTINO': {
      const placaAnterior = typeof detalles.placaAnterior === 'string' ? detalles.placaAnterior : undefined;
      return `Unidad creada para reemplazar a la de placa anterior${placaAnterior ? ` ${placaAnterior}` : ''}.`;
    }
    case 'REAPARICION_BAJA_CONFIRMADA': {
      const motivo = typeof detalles.motivo === 'string' ? detalles.motivo : undefined;
      return `Equipo dado de baja reapareció y vuelve a estar disponible${motivo ? ` (${motivo})` : ''}.`;
    }
    case 'DETECCION_CONTRATACION':
      return 'Se detectó la contratación formal del colaborador asociado a esta asignación temporal.';
    case 'ASIGNACION_HISTORICA': {
      const tipoDiadema = typeof detalles.tipoDiadema === 'string' ? detalles.tipoDiadema : undefined;
      return `Asignación registrada desde la carga histórica${colaborador ? ` a ${colaborador}` : ''}${tipoDiadema ? ` (${prettify(tipoDiadema)})` : ''}.`;
    }
    case 'DEVOLUCION_HISTORICA': {
      const resultado = traducirClasificacion(detalles.resultado) ?? (typeof detalles.resultado === 'string' ? prettify(detalles.resultado) : undefined);
      return `Devolución registrada desde la carga histórica${resultado ? ` — ${resultado}` : ''}.`;
    }
  }

  if (accion.startsWith('CAMBIO_ESTADO_')) {
    return `El estado del activo cambió a ${traducirEstado(accion.replace('CAMBIO_ESTADO_', '')) ?? accion}.`;
  }
  if (accion.startsWith('SOLICITUD_')) {
    return `Se generó una solicitud: ${prettify(accion.replace('SOLICITUD_', ''))}.`;
  }
  return prettify(accion) + '.';
}
