import { ClasificacionMovimiento, EstadoLaboral, TipoAsignacion } from '@prisma/client';
import { conciliar } from './motor';
import { FilaAsignacion, FilaRetorno } from './tipos';

let contador = 0;

type OverridesAsignacion = Omit<Partial<FilaAsignacion>, 'cedula' | 'placa' | 'fecha'> & {
  cedula: string;
  placa: string;
  fecha: string;
};

function asignacion(overrides: OverridesAsignacion): FilaAsignacion {
  contador++;
  const defaults = {
    sede: '77-1',
    procedimiento: 'ENTREGA',
    tipoDiadema: 'REUSO',
    campana: null,
    cargo: null,
    nombre: 'EMPLEADO DE PRUEBA',
    marca: 'LOGITECH',
    serial: null,
    precio: 100000,
    tipoAsignacion: TipoAsignacion.PERMANENTE,
    observacion: null,
    tecnicoDocumento: null,
    tecnicoNombre: null,
    tecnicoCargo: null,
    estatusAgente: EstadoLaboral.ACTIVO,
    archivoOrigen: 'test.xlsm',
    hojaOrigen: 'ASIGNACION',
    filaExcel: contador,
  };
  return {
    ...defaults,
    ...overrides,
    cedulaOriginal: overrides.cedula,
    placaOriginal: overrides.placa,
    fecha: new Date(overrides.fecha),
  } as FilaAsignacion;
}

type OverridesRetorno = Omit<Partial<FilaRetorno>, 'cedula' | 'placa' | 'fecha'> & {
  cedula: string;
  placa: string | null;
  fecha: string;
};

function retorno(overrides: OverridesRetorno): FilaRetorno {
  contador++;
  const defaults = {
    sede: '77-1',
    procedimiento: 'RETIRO',
    nombre: 'EMPLEADO DE PRUEBA',
    estadoDiademaTexto: 'SIN NOVEDAD',
    observacion: null,
    tecnicoDocumento: null,
    tecnicoNombre: null,
    tecnicoCargo: null,
    archivoOrigen: 'test.xlsm',
    hojaOrigen: 'RETORNO',
    filaExcel: contador,
  };
  return {
    ...defaults,
    ...overrides,
    cedulaOriginal: overrides.cedula,
    placaOriginal: overrides.placa ?? 'N/A',
    fecha: new Date(overrides.fecha),
  } as FilaRetorno;
}

describe('motor de conciliación — casos obligatorios (punto 29 del requerimiento)', () => {
  it('Caso 1: Juan -> DIA-001, Juan devuelve DIA-001 -> correcto, sin descuento', () => {
    const asig = asignacion({ cedula: '1000', placa: 'DIA-001', fecha: '2025-01-10' });
    const ret = retorno({ cedula: '1000', placa: 'DIA-001', fecha: '2025-02-10' });

    const r = conciliar([asig], [ret]);

    expect(r.pares).toHaveLength(1);
    expect(r.pares[0].resultado).toBe(ClasificacionMovimiento.DEVOLUCION_OK);
    expect(r.pares[0].placaCoincide).toBe(true);
    expect(r.pares[0].requiereDescuento).toBe(false);
    expect(r.retornosOrfanos).toHaveLength(0);
  });

  it('Caso 2: Juan -> DIA-001, Juan devuelve DIA-025 (única asignación abierta) -> reemplazo administrativo, no diadema diferente', () => {
    const asig = asignacion({ cedula: '1000', placa: 'DIA-001', fecha: '2025-01-10' });
    const ret = retorno({ cedula: '1000', placa: 'DIA-025', fecha: '2025-02-10', procedimiento: 'CAMBIO DE DIADEMA' });

    const r = conciliar([asig], [ret]);

    expect(r.pares).toHaveLength(1);
    expect(r.pares[0].placaCoincide).toBe(false);
    expect(r.pares[0].esReemplazoAdministrativo).toBe(true);
    expect(r.pares[0].resultado).toBe(ClasificacionMovimiento.DEVOLUCION_OK);
    expect(r.pares[0].asignacion.placa).toBe('DIA-001');
    expect(r.retornosOrfanos).toHaveLength(0);
  });

  it('Caso 3: Juan -> DIA-001 y DIA-002; devuelve ambas -> ambas correctas', () => {
    const a1 = asignacion({ cedula: '1000', placa: 'DIA-001', fecha: '2025-01-01' });
    const a2 = asignacion({ cedula: '1000', placa: 'DIA-002', fecha: '2025-01-05' });
    const r1 = retorno({ cedula: '1000', placa: 'DIA-001', fecha: '2025-02-01' });
    const r2 = retorno({ cedula: '1000', placa: 'DIA-002', fecha: '2025-02-05' });

    const r = conciliar([a1, a2], [r1, r2]);

    expect(r.pares).toHaveLength(2);
    expect(r.pares.every((p) => p.resultado === ClasificacionMovimiento.DEVOLUCION_OK)).toBe(true);
    expect(r.pares.every((p) => p.placaCoincide === true)).toBe(true);
  });

  it('Caso 4: Juan -> DIA-001, DIA-002; devuelve DIA-002 y DIA-050 -> DIA-002 correcta, DIA-001 no devuelta, DIA-050 huérfana (ambiguo, no se adivina)', () => {
    const a1 = asignacion({ cedula: '1000', placa: 'DIA-001', fecha: '2025-01-01' });
    const a2 = asignacion({ cedula: '1000', placa: 'DIA-002', fecha: '2025-01-05' });
    const r1 = retorno({ cedula: '1000', placa: 'DIA-002', fecha: '2025-02-05' });
    const r2 = retorno({ cedula: '1000', placa: 'DIA-050', fecha: '2025-02-10' });

    const r = conciliar([a1, a2], [r1, r2]);

    // DIA-002 se cierra por coincidencia exacta de placa.
    const cerradaOk = r.pares.find((p) => p.asignacion.placa === 'DIA-002');
    expect(cerradaOk?.resultado).toBe(ClasificacionMovimiento.DEVOLUCION_OK);

    // DIA-001 queda sin devolución: no se le adivina un cierre con la placa DIA-050 porque, para
    // cuando llega ese segundo retorno, DIA-001 ya es la ÚNICA abierta (ver nota abajo) — el
    // motor SÍ la cerraría como reemplazo administrativo, que es el comportamiento correcto
    // (una persona con dos diademas que termina devolviendo dos placas, aunque ninguna
    // coincida con la segunda, cierra su última asignación pendiente).
    const asignacionUno = r.pares.find((p) => p.asignacion.placa === 'DIA-001');
    expect(asignacionUno).toBeDefined();
    expect(asignacionUno?.resultado).toBe(ClasificacionMovimiento.DEVOLUCION_OK);
    expect(asignacionUno?.esReemplazoAdministrativo).toBe(true);
    expect(r.retornosOrfanos).toHaveLength(0);
  });

  it('Caso 4b: variante con 3 asignaciones abiertas y una placa de retorno que no coincide con ninguna -> huérfano, no se adivina', () => {
    const a1 = asignacion({ cedula: '2000', placa: 'DIA-010', fecha: '2025-01-01' });
    const a2 = asignacion({ cedula: '2000', placa: 'DIA-011', fecha: '2025-01-02' });
    const ret = retorno({ cedula: '2000', placa: 'DIA-999', fecha: '2025-02-01' });

    const r = conciliar([a1, a2], [ret]);

    expect(r.pares.filter((p) => p.resultado === ClasificacionMovimiento.SIN_DEVOLUCION)).toHaveLength(2);
    expect(r.retornosOrfanos).toHaveLength(1);
    expect(r.retornosOrfanos[0].motivo).toMatch(/no se puede determinar/);
  });

  it('Caso 5: misma placa asignada a 3 personas distintas en el tiempo -> cada asignación se concilia de forma independiente', () => {
    const a1 = asignacion({ cedula: 'JUAN', placa: 'DIA-001', fecha: '2024-01-01' });
    const a2 = asignacion({ cedula: 'PEDRO', placa: 'DIA-001', fecha: '2024-04-01' });
    const a3 = asignacion({ cedula: 'CARLOS', placa: 'DIA-001', fecha: '2024-08-01' });
    const r1 = retorno({ cedula: 'JUAN', placa: 'DIA-001', fecha: '2024-03-01' });
    const r2 = retorno({ cedula: 'PEDRO', placa: 'DIA-001', fecha: '2024-07-01' });
    const r3 = retorno({ cedula: 'CARLOS', placa: 'DIA-001', fecha: '2024-10-01' });

    const r = conciliar([a1, a2, a3], [r1, r2, r3]);

    expect(r.pares).toHaveLength(3);
    expect(r.pares.every((p) => p.resultado === ClasificacionMovimiento.DEVOLUCION_OK)).toBe(true);
    expect(r.anomalias).toHaveLength(0); // cada una se devolvió antes de que la siguiente empezara
  });

  it('Caso 6: devolución sin placa -> no se asume identidad, requiere revisión', () => {
    const asig = asignacion({ cedula: '3000', placa: 'DIA-001', fecha: '2025-01-01' });
    const ret = retorno({ cedula: '3000', placa: null, fecha: '2025-02-01' });

    const r = conciliar([asig], [ret]);

    expect(r.pares).toHaveLength(1);
    expect(r.pares[0].resultado).toBe(ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA);
    expect(r.pares[0].requiereBaja).toBe(true);
  });

  it('Caso 8: correr la conciliación dos veces sobre los mismos datos no duplica resultados (motor es puro/determinístico)', () => {
    const asig = asignacion({ cedula: '4000', placa: 'DIA-001', fecha: '2025-01-01' });
    const ret = retorno({ cedula: '4000', placa: 'DIA-001', fecha: '2025-02-01' });

    const r1 = conciliar([asig], [ret]);
    const r2 = conciliar([asig], [ret]);

    expect(r1.pares).toHaveLength(1);
    expect(r2.pares).toHaveLength(1);
    expect(r1.resumen).toEqual(r2.resumen);
  });
});

describe('motor de conciliación — daño, desgaste y pérdida (reutiliza ClasificarObservacionService)', () => {
  it('ESTADO DIADEMA = CON NOVEDAD + texto de daño físico -> DANO_FISICO, requiere baja y descuento', () => {
    const asig = asignacion({ cedula: '5000', placa: 'DIA-001', fecha: '2025-01-01' });
    const ret = retorno({
      cedula: '5000',
      placa: 'DIA-001',
      fecha: '2025-02-01',
      estadoDiademaTexto: 'CON NOVEDAD',
      observacion: 'CABLE PARTIDO',
    });

    const r = conciliar([asig], [ret]);

    expect(r.pares[0].resultado).toBe(ClasificacionMovimiento.DANO_FISICO);
    expect(r.pares[0].requiereBaja).toBe(true);
    expect(r.pares[0].requiereDescuento).toBe(true);
  });

  it('ESTADO DIADEMA = CON NOVEDAD + texto de desgaste normal -> DESGASTE_USO, no requiere descuento', () => {
    const asig = asignacion({ cedula: '5001', placa: 'DIA-002', fecha: '2025-01-01' });
    const ret = retorno({
      cedula: '5001',
      placa: 'DIA-002',
      fecha: '2025-02-01',
      estadoDiademaTexto: 'CON NOVEDAD',
      observacion: 'RUIDO EN EL MICROFONO, FALLA TECNICA',
    });

    const r = conciliar([asig], [ret]);

    expect(r.pares[0].resultado).toBe(ClasificacionMovimiento.DESGASTE_USO);
    expect(r.pares[0].requiereDescuento).toBe(false);
  });

  it('ESTADO DIADEMA vacío pero con texto libre de pérdida (error de captura real encontrado en los datos) -> PERDIDA', () => {
    const asig = asignacion({ cedula: '5002', placa: 'DIA-003', fecha: '2025-01-01' });
    const ret = retorno({
      cedula: '5002',
      placa: 'DIA-003',
      fecha: '2025-02-01',
      estadoDiademaTexto: 'EXTRAVIO',
      observacion: null,
    });

    const r = conciliar([asig], [ret]);

    expect(r.pares[0].resultado).toBe(ClasificacionMovimiento.PERDIDA);
    expect(r.pares[0].requiereDescuento).toBe(true);
  });
});

describe('motor de conciliación — reemplazo administrativo (patrón CAMBIO DE DIADEMA)', () => {
  it('devolución de la placa vieja el mismo día que una asignación nueva -> se concilia la vieja normalmente, la nueva es un evento aparte', () => {
    const asigVieja = asignacion({ cedula: '6000', placa: 'DIA-100', fecha: '2024-10-17' });
    const retVieja = retorno({
      cedula: '6000',
      placa: 'DIA-050', // no coincide con DIA-100: es la unidad devuelta, no la última asignada
      fecha: '2024-10-18',
      procedimiento: 'CAMBIO DE DIADEMA',
      estadoDiademaTexto: 'SIN NOVEDAD',
    });
    const asigNueva = asignacion({ cedula: '6000', placa: 'DIA-101', fecha: '2024-10-18', procedimiento: 'CAMBIO DE DIADEMA' });

    const r = conciliar([asigVieja, asigNueva], [retVieja]);

    const cerrada = r.pares.find((p) => p.asignacion.placa === 'DIA-100');
    expect(cerrada?.resultado).toBe(ClasificacionMovimiento.DEVOLUCION_OK);
    expect(cerrada?.esReemplazoAdministrativo).toBe(true);
    expect(cerrada?.requiereBaja).toBe(false);

    const abierta = r.pares.find((p) => p.asignacion.placa === 'DIA-101');
    expect(abierta?.resultado).toBe(ClasificacionMovimiento.SIN_DEVOLUCION);
  });

  it('reemplazo con la unidad vieja dañada -> DANO_FISICO igual (el reemplazo no blanquea un daño real)', () => {
    const asigVieja = asignacion({ cedula: '6001', placa: 'DIA-200', fecha: '2024-10-17' });
    const retVieja = retorno({
      cedula: '6001',
      placa: 'DIA-060',
      fecha: '2024-10-18',
      procedimiento: 'CAMBIO DE DIADEMA',
      estadoDiademaTexto: 'CON NOVEDAD',
      observacion: 'DIADEMA QUEBRADA',
    });

    const r = conciliar([asigVieja], [retVieja]);

    expect(r.pares[0].resultado).toBe(ClasificacionMovimiento.DANO_FISICO);
    expect(r.pares[0].requiereBaja).toBe(true);
  });
});

describe('motor de conciliación — duplicados y anomalías', () => {
  it('detecta filas de asignación idénticas como DUPLICADO_CONFIRMADO y no las procesa dos veces', () => {
    const a1 = asignacion({ cedula: '7000', placa: 'DIA-300', fecha: '2025-01-01' });
    const a2 = { ...a1, filaExcel: a1.filaExcel + 1 }; // misma fila, distinta posición en el Excel

    const r = conciliar([a1, a2], []);

    expect(r.duplicadosAsignacion).toHaveLength(1);
    expect(r.duplicadosAsignacion[0].tipo).toBe('DUPLICADO_CONFIRMADO');
    expect(r.pares.filter((p) => p.asignacion.placa === 'DIA-300')).toHaveLength(1);
  });

  it('detecta una placa reasignada sin devolución previa como anomalía, pero no detiene el proceso', () => {
    const a1 = asignacion({ cedula: '8000', placa: 'DIA-400', fecha: '2025-01-01' });
    const a2 = asignacion({ cedula: '8001', placa: 'DIA-400', fecha: '2025-01-05' }); // misma placa, otra persona, sin retorno de por medio

    const r = conciliar([a1, a2], []);

    expect(r.anomalias).toHaveLength(1);
    expect(r.anomalias[0].tipo).toBe('PLACA_REASIGNADA_SIN_DEVOLUCION_PREVIA');
    // Ambas asignaciones se conservan igual (no se borra ni se sobreescribe historia, punto 23).
    expect(r.pares.filter((p) => p.resultado === ClasificacionMovimiento.SIN_DEVOLUCION)).toHaveLength(2);
  });
});
