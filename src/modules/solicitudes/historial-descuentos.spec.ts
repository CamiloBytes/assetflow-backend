import { NotFoundException, ValidationPipe } from '@nestjs/common';
import { RolNombre } from '../../common/enums/rol.enum';
import { ListarDescuentosQueryDto } from './dto/listar-descuentos.query.dto';
import { SolicitudesService } from './solicitudes.service';

describe('Historial de descuentos', () => {
  const usuario = { id: 7, rol: RolNombre.TECNICO };
  const filtro = {
    tipoSolicitud: 'DESCUENTO',
    estadoSolicitud: { in: ['APROBADA', 'RECHAZADA'] },
    activo: { idSede: { in: [19] } },
  };

  function montar() {
    const solicitud = {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn().mockResolvedValue([{ id: 12, asignacionOrigen: null }]),
      findFirst: jest.fn().mockResolvedValue(null),
    };
    const accesoDe = jest.fn().mockResolvedValue({ todas: false, editar: [19], ver: [] });
    const service = new SolicitudesService({ solicitud } as never, {} as never, {} as never, { accesoDe } as never);
    return { service, solicitud, accesoDe };
  }

  it('incluye los registros manuales al listar sin cédula y aplica el mismo filtro al total', async () => {
    const { service, solicitud } = montar();
    await expect(service.listarDescuentos({}, usuario)).resolves.toMatchObject({
      total: 1, pagina: 1, items: [{ id: 12, asignacionOrigen: null }],
    });
    expect(solicitud.count).toHaveBeenCalledWith({ where: filtro });
    expect(solicitud.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: filtro, skip: 0, take: 10 }));
  });

  it('busca el documento exacto de la asignación de origen con sus ceros iniciales', async () => {
    const { service, solicitud, accesoDe } = montar();
    const pipe = new ValidationPipe({ transform: true });
    const dto = await pipe.transform({ cedula: ' 00123 ', pagina: '2', limite: '5' }, { type: 'query', metatype: ListarDescuentosQueryDto });
    await service.listarDescuentos(dto, usuario);
    expect(accesoDe).toHaveBeenCalledWith(7, 'TECNICO');
    expect(solicitud.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ...filtro, asignacionOrigen: { empleado: { identificacion: '00123' } } },
      orderBy: [{ fechaRespuesta: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      skip: 5,
      take: 5,
    }));
  });

  it('exige el mismo alcance y estado para acceder directamente a un detalle', async () => {
    const { service, solicitud } = montar();
    await expect(service.detalleDescuento(12, usuario)).rejects.toThrow(NotFoundException);
    expect(solicitud.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { ...filtro, id: 12 } }));
  });
});
