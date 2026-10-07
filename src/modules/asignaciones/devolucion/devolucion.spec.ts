import { getMetadataStorage } from 'class-validator';
import { ROLES_KEY } from '../../../common/decorators/roles.decorator';
import { RolNombre } from '../../../common/enums/rol.enum';
import { AsignacionesController } from '../asignaciones.controller';
import { DevolucionDto } from '../dto/devolucion.dto';
import { AccionPendiente, ROLES_POR_ACCION } from './devolucion.enums';
import { IDS_PREGUNTAS_DEVOLUCION, PREGUNTAS_DEVOLUCION, preguntaAplica } from './preguntas-devolucion';

const rolesDe = (metodo: (...args: any[]) => unknown): RolNombre[] => Reflect.getMetadata(ROLES_KEY, metodo);
const proto = AsignacionesController.prototype;

describe('permisos de la devolución (se aplican en el backend, no se confía en ocultar campos en la UI)', () => {
  it('solo ADMIN_ACTIVOS_TI puede registrar/modificar una placa (replaquetado)', () => {
    expect(rolesDe(proto.replaquetear)).toEqual([RolNombre.ADMIN_ACTIVOS_TI]);
    expect(ROLES_POR_ACCION[AccionPendiente.REGISTRAR_NUEVA_PLACA]).toEqual([RolNombre.ADMIN_ACTIVOS_TI]);
  });

  it('TECNICO, TECNICO_II y ADMIN_ACTIVOS_TI pueden iniciar la devolución, responder el cuestionario y consultarlo', () => {
    const esperados = [RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI];
    expect(rolesDe(proto.devolver)).toEqual(esperados);
    expect(rolesDe(proto.preguntasDevolucion)).toEqual(esperados);
    expect(rolesDe(proto.cambiar)).toEqual(esperados);
  });

  it('el informe de auditoría de la devolución es de consulta para los roles operativos y el admin del sistema', () => {
    expect(rolesDe(proto.informeDevolucion)).toEqual(
      expect.arrayContaining([RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA]),
    );
    expect(rolesDe(proto.informeDevolucion)).not.toContain(RolNombre.INVITADO);
  });

  it('la pregunta de placa nueva se publica como exclusiva de ADMIN_ACTIVOS_TI', () => {
    expect(PREGUNTAS_DEVOLUCION.find((p) => p.id === 'nuevaPlaca')!.soloRoles).toEqual([RolNombre.ADMIN_ACTIVOS_TI]);
  });
});

describe('cuestionario de devolución', () => {
  it('las preguntas publicadas son exactamente los campos que acepta el DTO (no hay campos sin pregunta ni preguntas sin campo)', () => {
    const propiedadesDto = new Set(
      getMetadataStorage()
        .getTargetValidationMetadatas(DevolucionDto, '', true, false)
        .map((m) => m.propertyName),
    );
    expect([...propiedadesDto].sort()).toEqual([...IDS_PREGUNTAS_DEVOLUCION].sort());
  });

  it('ninguna pregunta es un resultado: no hay forma de elegir DEVOLUCION_OK, BAJA, GARANTIA o REPLAQUETADO', () => {
    const textoPublicado = JSON.stringify(PREGUNTAS_DEVOLUCION);
    for (const resultado of ['DEVOLUCION_OK', 'BAJA', 'GARANTIA', 'REPLAQUETADO', 'DISPONIBLE', 'DADO_DE_BAJA']) {
      expect(textoPublicado).not.toContain(`"${resultado}"`);
    }
    expect(IDS_PREGUNTAS_DEVOLUCION).not.toEqual(expect.arrayContaining(['resultado', 'clasificacion', 'estadoFinal']));
  });

  const pregunta = (id: string) => PREGUNTAS_DEVOLUCION.find((p) => p.id === id)!;

  it('la rama funcional no pregunta fallas y la no funcional no pregunta daño físico', () => {
    const funcional = { funcional: true };
    expect(preguntaAplica(pregunta('danioFisico'), funcional)).toBe(true);
    expect(preguntaAplica(pregunta('fallasPrincipales'), funcional)).toBe(false);

    const noFuncional = { funcional: false };
    expect(preguntaAplica(pregunta('danioFisico'), noFuncional)).toBe(false);
    expect(preguntaAplica(pregunta('afectaFuncionamiento'), noFuncional)).toBe(false);
    expect(preguntaAplica(pregunta('fallasPrincipales'), noFuncional)).toBe(true);
  });

  it('el tipo de daño aplica con daño físico en una unidad funcional, o con "Daño físico" como falla principal', () => {
    expect(preguntaAplica(pregunta('tiposDanio'), { funcional: true, danioFisico: false })).toBe(false);
    expect(preguntaAplica(pregunta('tiposDanio'), { funcional: true, danioFisico: true })).toBe(true);
    expect(preguntaAplica(pregunta('tiposDanio'), { funcional: false, fallasPrincipales: ['SIN_CONEXION'] })).toBe(false);
    expect(preguntaAplica(pregunta('tiposDanio'), { funcional: false, fallasPrincipales: ['DANO_FISICO'] })).toBe(true);
  });

  it('con placa visible se pide el número; sin placa visible, la identidad y su método', () => {
    expect(preguntaAplica(pregunta('numeroPlaca'), { placaVisible: true })).toBe(true);
    expect(preguntaAplica(pregunta('identidadConfirmada'), { placaVisible: true })).toBe(false);
    expect(preguntaAplica(pregunta('identidadConfirmada'), { placaVisible: false })).toBe(true);
    expect(preguntaAplica(pregunta('metodoConfirmacion'), { placaVisible: false })).toBe(false);
    expect(preguntaAplica(pregunta('metodoConfirmacion'), { placaVisible: false, identidadConfirmada: true })).toBe(true);
    expect(preguntaAplica(pregunta('observacionMetodo'), { metodoConfirmacion: 'SERIAL' })).toBe(false);
    expect(preguntaAplica(pregunta('observacionMetodo'), { metodoConfirmacion: 'OTRO_METODO' })).toBe(true);
  });

  it('la placa nueva solo aplica sin placa visible, con identidad confirmada y la unidad funcional', () => {
    const base = { funcional: true, danioFisico: false, placaVisible: false, identidadConfirmada: true };
    expect(preguntaAplica(pregunta('nuevaPlaca'), base)).toBe(true);
    expect(preguntaAplica(pregunta('nuevaPlaca'), { ...base, placaVisible: true })).toBe(false);
    expect(preguntaAplica(pregunta('nuevaPlaca'), { ...base, identidadConfirmada: false })).toBe(false);
    expect(preguntaAplica(pregunta('nuevaPlaca'), { ...base, funcional: false })).toBe(false);
    // Un daño que afecta el funcionamiento deja la unidad no funcional: no se replaquetea.
    expect(preguntaAplica(pregunta('nuevaPlaca'), { ...base, danioFisico: true, afectaFuncionamiento: true })).toBe(false);
    expect(preguntaAplica(pregunta('nuevaPlaca'), { ...base, danioFisico: true, afectaFuncionamiento: false })).toBe(true);
  });
});
