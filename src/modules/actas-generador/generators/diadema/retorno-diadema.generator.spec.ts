import { ClasificacionMovimiento, EstadoActivo, TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { RetornoDiademaGenerator } from './retorno-diadema.generator';
import { GenerarActaDto } from '../../dto/generar-acta.dto';
import { informeDesdeAsignacion } from '../../../asignaciones/devolucion/informe-devolucion';
import { asignacionDevueltaConCuestionario } from '../../../asignaciones/devolucion/informe-devolucion.test-util';

function dtoBase(overrides: Partial<GenerarActaDto> = {}): GenerarActaDto {
  return {
    tipoActivo: TipoActivoActa.DIADEMA,
    tipoOperacion: TipoOperacionActa.DEVOLUCION,
    sede: '772',
    idRegistro: 10,
    fecha: '2026-10-08',
    activo: { marca: 'Logitech', placaActivo: 'DIA-001', estadoDiadema: 'FUNCIONAL' },
    empleadoEntrega: { nombre: 'Empleado', documento: '2' },
    empleadoRecibe: { nombre: 'Técnico', documento: '1', cargo: 'Técnico Nivel 1' },
    observaciones: 'Observaciones del informe',
    ...overrides,
  } as GenerarActaDto;
}

/** Aplana el documento pdfmake a texto para poder buscar lo que el acta muestra. */
function textoDelDocumento(doc: unknown): string {
  const piezas: string[] = [];
  const recorrer = (nodo: unknown): void => {
    if (typeof nodo === 'string') piezas.push(nodo);
    else if (Array.isArray(nodo)) nodo.forEach(recorrer);
    else if (nodo && typeof nodo === 'object') Object.values(nodo as object).forEach(recorrer);
  };
  recorrer(doc);
  return piezas.join('\n');
}

describe('RetornoDiademaGenerator — acta de devolución con las respuestas de la inspección', () => {
  const generador = new RetornoDiademaGenerator();

  it('14. muestra tipo de movimiento, estado de la unidad, daño, placa y resultado tomados del informe', () => {
    const informe = informeDesdeAsignacion(
      asignacionDevueltaConCuestionario(
        { funcional: true, danioFisico: true, tiposDanio: ['CABLE_DETERIORADO' as any], afectaFuncionamiento: false, placaVisible: true, numeroPlaca: 'DIA-001' },
        { resultado: ClasificacionMovimiento.DEVOLUCION_OK, estadoFinal: EstadoActivo.DISPONIBLE },
      ),
    );

    const doc = generador.construirDocumento(dtoBase(), 'CON-1', {}, { informeDevolucion: informe });
    const texto = textoDelDocumento(doc);

    expect(texto).toContain('INSPECCIÓN DE LA DEVOLUCIÓN');
    expect(texto).toContain('Tipo de movimiento');
    expect(texto).toContain('DEVOLUCIÓN');
    expect(texto).toContain('Estado de la unidad');
    expect(texto).toContain('FUNCIONAL');
    expect(texto).toContain('Daño físico');
    expect(texto).toContain('Tipo de daño');
    expect(texto).toContain('Cable deteriorado');
    expect(texto).toContain('El daño afecta el funcionamiento');
    expect(texto).toContain('Visible y coincide con el activo registrado');
    expect(texto).toContain('Resultado de la devolución');
    expect(texto).toContain('Devolución sin novedad');
    // Las observaciones siguen saliendo en su sección (el servicio las reemplaza por las generadas).
    expect(texto).toContain('Observaciones del informe');
  });

  it('una unidad sin placa visible muestra el método de identificación', () => {
    const informe = informeDesdeAsignacion(
      asignacionDevueltaConCuestionario(
        { funcional: true, danioFisico: false, placaVisible: false, identidadConfirmada: true, metodoConfirmacion: 'SERIAL' as any },
        { resultado: ClasificacionMovimiento.SIN_PLACA_CONFIRMADA, estadoFinal: EstadoActivo.EN_REVISION },
      ),
    );

    const texto = textoDelDocumento(generador.construirDocumento(dtoBase(), 'CON-1', {}, { informeDevolucion: informe }));

    expect(texto).toContain('Estado de la placa');
    expect(texto).toContain('No visible');
    expect(texto).toContain('Método de identificación');
    expect(texto).toContain('Serial');
    expect(texto).toContain('requiere replaquetado');
  });

  it('un cambio se rotula como CAMBIO en el acta', () => {
    const fila = asignacionDevueltaConCuestionario(
      { funcional: true, danioFisico: false, placaVisible: true, numeroPlaca: 'DIA-001' },
      { resultado: ClasificacionMovimiento.DEVOLUCION_OK, estadoFinal: EstadoActivo.DISPONIBLE },
      { actas: [{ id: 77, tipoMovimiento: 'CAMBIO' as any, usuario: { id: 7, nombre: 'Tecnico Prueba' } }] },
    );

    const texto = textoDelDocumento(generador.construirDocumento(dtoBase(), 'CON-1', {}, { informeDevolucion: informeDesdeAsignacion(fila) }));

    expect(texto).toMatch(/Tipo de movimiento\s+CAMBIO/);
  });

  it('sin informe (devolución anterior al cuestionario) el acta no muestra la sección y conserva su formato de siempre', () => {
    const texto = textoDelDocumento(generador.construirDocumento(dtoBase(), 'CON-1', {}));

    expect(texto).not.toContain('INSPECCIÓN DE LA DEVOLUCIÓN');
    expect(texto).toContain('OBSERVACIONES');
    expect(texto).toContain('Observaciones del informe');
  });
});
