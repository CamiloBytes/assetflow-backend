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

describe('RetornoDiademaGenerator — acta de devolución', () => {
  const generador = new RetornoDiademaGenerator();

  const informe = () =>
    informeDesdeAsignacion(
      asignacionDevueltaConCuestionario(
        { funcional: true, danioFisico: false, placaVisible: true, numeroPlaca: 'DIA-001' },
        { resultado: ClasificacionMovimiento.DEVOLUCION_OK, estadoFinal: EstadoActivo.DISPONIBLE },
      ),
    );

  it('no incluye la sección "INSPECCIÓN DE LA DEVOLUCIÓN", con o sin informe', () => {
    const conInforme = textoDelDocumento(generador.construirDocumento(dtoBase(), 'CON-1', {}, { informeDevolucion: informe() }));
    const sinInforme = textoDelDocumento(generador.construirDocumento(dtoBase(), 'CON-1', {}));

    for (const texto of [conInforme, sinInforme]) {
      expect(texto).not.toContain('INSPECCIÓN DE LA DEVOLUCIÓN');
      expect(texto).not.toContain('Tipo de movimiento');
      expect(texto).toContain('OBSERVACIONES');
      expect(texto).toContain('Observaciones del informe');
    }
  });
});
