import { snapshotEntrada, snapshotSalida } from './acta-traslado.snapshot';
import { PropiedadElementos } from '../dto/traslados.dto';

const origen = { id: 1, codigo: '77-1', nombre: 'Calle 77-1', ciudad: 'BARRANQUILLA' };
const destino = { id: 2, codigo: 'TOBERIN', nombre: 'Toberin', ciudad: null };
const items = [
  { numeroActivo: 'EC-D1', serial: 'SN1', activo: { serial: 'SN1', categoria: { nombreCategoria: 'DIADEMA' }, tipoActivo: { descripcion: null, marca: 'LOGITECH', modelo: null } } },
  { numeroActivo: 'EC-D2', serial: null, activo: { serial: null, categoria: null, tipoActivo: null } },
];
describe('instantáneas del FA-F-22', () => {
  const salida = snapshotSalida({ sedeOrigen: origen, sedeDestino: destino, fecha: new Date('2026-11-20T19:35:00Z'), nombreVigilante: '  Samiento ', observaciones: '  ', propiedadElementos: PropiedadElementos.ATLANTIC, nombreTercero: 'ignorado', items });
  it('congela una fila por activo y deja null lo ausente', () => {
    expect(salida.elementos).toEqual([
      { categoria: 'DIADEMA', descripcion: 'DIADEMA', modelo: null, marca: 'LOGITECH', serial: 'SN1', placa: 'EC-D1' },
      { categoria: null, descripcion: null, modelo: null, marca: null, serial: null, placa: 'EC-D2' }]);
    expect(salida).toMatchObject({ etapa: 'SALIDA', ciudad: 'BARRANQUILLA', nombreVigilante: 'Samiento', observaciones: null, nombreTercero: null });
  });
  it('la entrada reutiliza elementos y propiedad de la salida, con vigilante y ciudad propios', () => {
    const entrada = snapshotEntrada({ sedeOrigen: origen, sedeDestino: destino, fecha: new Date('2026-11-21T14:00:00Z'), nombreVigilante: 'Otro vigilante', observaciones: 'Todo completo', salida });
    expect(entrada.elementos).toBe(salida.elementos);
    expect(entrada).toMatchObject({ etapa: 'ENTRADA', ciudad: null, nombreVigilante: 'Otro vigilante', propiedadElementos: 'ATLANTIC', observaciones: 'Todo completo' });
  });
  it('propiedad de tercero conserva el nombre; si la salida es antigua no inventa nada', () => {
    const t = snapshotSalida({ sedeOrigen: origen, sedeDestino: destino, fecha: new Date(), nombreVigilante: 'V', propiedadElementos: PropiedadElementos.TERCERO, nombreTercero: ' ACME ', items });
    expect(t.nombreTercero).toBe('ACME');
    expect(snapshotEntrada({ sedeOrigen: origen, sedeDestino: destino, fecha: new Date(), nombreVigilante: 'V', salida: t }).nombreTercero).toBe('ACME');
    const vieja = snapshotEntrada({ sedeOrigen: origen, sedeDestino: destino, fecha: new Date(), nombreVigilante: 'V', salida: null });
    expect(vieja).toMatchObject({ elementos: null, propiedadElementos: null });
  });
  it('no se altera si el catálogo cambia después', () => {
    const copia = JSON.parse(JSON.stringify(salida.elementos));
    items[0].activo.tipoActivo!.marca = 'OTRA'; items[0].numeroActivo = 'CAMBIADA';
    expect(salida.elementos).toEqual(copia);
  });
});
