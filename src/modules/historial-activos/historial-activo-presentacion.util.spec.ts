import { construirDescripcion, traducirAccion } from './historial-activo-presentacion.util';

/**
 * Un cambio deja dos filas de historial (unidad retirada + unidad entregada) con el MISMO
 * codigoOperacion. Si las etiquetas no distinguen cuál es cuál, el usuario ve dos eventos que
 * parecen no relacionados, que es justo la confusión que el código de operación viene a evitar.
 */
describe('traducirAccion — CAMBIO', () => {
  it('distingue la unidad retirada de la entregada y fija los estados que realmente aplica', () => {
    const retirada = traducirAccion('CAMBIO', { rolEnElCambio: 'ACTIVO_RETIRADO', clasificacion: 'DEVOLUCION_OK' });
    expect(retirada).toEqual({
      etiqueta: 'Cambio de unidad — unidad retirada',
      estadoAnterior: 'Asignado',
      estadoPosterior: 'Disponible',
    });

    const entregada = traducirAccion('CAMBIO', { rolEnElCambio: 'ACTIVO_ENTREGADO' });
    expect(entregada).toEqual({
      etiqueta: 'Cambio de unidad — unidad entregada',
      estadoAnterior: 'Disponible',
      estadoPosterior: 'Asignado',
    });
  });

  it('una unidad retirada con daño NO queda disponible', () => {
    const retirada = traducirAccion('CAMBIO', { rolEnElCambio: 'ACTIVO_RETIRADO', clasificacion: 'DANO_FISICO' });
    expect(retirada.estadoPosterior).toBe('En revisión');
  });

  it('sin rolEnElCambio no inventa el lado ni el estado', () => {
    const sinRol = traducirAccion('CAMBIO', {});
    expect(sinRol).toEqual({ etiqueta: 'Cambio de unidad' });
  });
});

describe('traducirAccion — DEVOLUCION_EN_GARANTIA', () => {
  it('no es un estado final del ciclo: la unidad queda en garantía', () => {
    expect(traducirAccion('DEVOLUCION_EN_GARANTIA')).toEqual({
      etiqueta: 'Devolución por defecto de fabricante (pasa a garantía)',
      estadoAnterior: 'Asignado',
      estadoPosterior: 'En garantía',
    });
  });
});

describe('construirDescripcion — CAMBIO', () => {
  it('lado retirado: dice qué placa se recibió en lugar de la asignada', () => {
    const texto = construirDescripcion(
      'CAMBIO',
      { rolEnElCambio: 'ACTIVO_RETIRADO', numeroActivoRecibido: 'DIA-025', clasificacion: 'DIADEMA_DIFERENTE' },
      { numeroActivoRecibido: 'DIA-025' },
    );

    expect(texto).toContain('Unidad retirada en un cambio');
    expect(texto).toContain('DIA-025');
    expect(texto).toContain('quedó en revisión');
  });

  it('lado entregado: nombra al colaborador y la unidad que reemplaza', () => {
    const texto = construirDescripcion(
      'CAMBIO',
      { rolEnElCambio: 'ACTIVO_ENTREGADO', numeroActivoRetirado: 'DIA-001' },
      { colaborador: { nombre: 'Ana Pérez', identificacion: '101' } },
    );

    expect(texto).toBe('Unidad entregada en un cambio a Ana Pérez (C.C. 101) en reemplazo de DIA-001.');
  });
});

describe('construirDescripcion — DEVOLUCION_EN_GARANTIA', () => {
  it('aclara que no genera baja ni descuento', () => {
    const texto = construirDescripcion('DEVOLUCION_EN_GARANTIA', { falla: 'Falla funcional: fallas de conexión' }, {});

    expect(texto).toContain('defecto declarado como de fabricante');
    expect(texto).toContain('sin baja ni descuento');
    expect(texto).toContain('fallas de conexión');
  });
});