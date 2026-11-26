import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  SedesAccesoService,
  coberturaVigente,
  esSoloLectura,
  exigirSedeEditable,
  filtroSedesActivo,
} from './sedes-acceso.service';

const FUTURO = new Date(Date.now() + 86_400_000);
const PASADO = new Date(Date.now() - 86_400_000);

function crear(usuario: any, extra: any = {}) {
  const prisma: any = {
    usuarioSistema: { findUnique: jest.fn(async () => usuario), update: jest.fn() },
    usuarioSedeCobertura: { deleteMany: jest.fn(), createMany: jest.fn() },
    sede: { count: jest.fn(async () => 2) },
    $transaction: jest.fn(async (ops: any[]) => ops),
    ...extra,
  };
  return { service: new SedesAccesoService(prisma), prisma };
}

describe('coberturaVigente', () => {
  it('sin fecha de fin es indefinida; con fecha vale hasta ese instante', () => {
    expect(coberturaVigente({ fechaFin: null })).toBe(true);
    expect(coberturaVigente({ fechaFin: FUTURO })).toBe(true);
    expect(coberturaVigente({ fechaFin: PASADO })).toBe(false);
  });
});

describe('SedesAccesoService.accesoDe', () => {
  it('administración ve todas las sedes (sin consultar la BD)', async () => {
    const { service, prisma } = crear(null);
    expect(await service.accesoDe(1, 'ADMIN_ACTIVOS_TI')).toEqual({ todas: true, editar: [], ver: [] });
    expect(await service.accesoDe(1, 'ADMIN_SISTEMA')).toEqual({ todas: true, editar: [], ver: [] });
    expect(prisma.usuarioSistema.findUnique).not.toHaveBeenCalled();
  });

  it('sin sede no accede a nada (falla cerrado)', async () => {
    const { service } = crear({ idSede: null, sedesCobertura: [] });
    expect(await service.accesoDe(5, 'TECNICO_II')).toEqual({ todas: false, editar: [], ver: [] });
  });

  it('nivel 2: principal es Editar; cobertura Editar suma; Ver va aparte; la vencida no cuenta', async () => {
    const { service } = crear({
      idSede: 1,
      sedesCobertura: [
        { idSede: 2, nivel: 'EDITAR', fechaFin: FUTURO },
        { idSede: 3, nivel: 'VER', fechaFin: null },
        { idSede: 4, nivel: 'EDITAR', fechaFin: PASADO },
      ],
    });
    const r = await service.accesoDe(5, 'TECNICO_II');
    expect(r.todas).toBe(false);
    expect(r.editar.sort()).toEqual([1, 2]);
    expect(r.ver).toEqual([3]);
  });

  it('una cobertura VER sobre la sede principal no la degrada', async () => {
    const { service } = crear({ idSede: 1, sedesCobertura: [{ idSede: 1, nivel: 'VER', fechaFin: null }] });
    expect(await service.accesoDe(5, 'TECNICO_II')).toEqual({ todas: false, editar: [1], ver: [] });
  });

  it('nivel 1 solo tiene su sede principal: ignora cualquier cobertura', async () => {
    const { service } = crear({ idSede: 1, sedesCobertura: [{ idSede: 2, nivel: 'EDITAR', fechaFin: null }] });
    expect(await service.accesoDe(5, 'TECNICO')).toEqual({ todas: false, editar: [1], ver: [] });
  });
});

describe('helpers de sede', () => {
  const acceso = { todas: false, editar: [1], ver: [2] };
  it('filtroSedesActivo: undefined para admin; sedes visibles para técnico; vacío sin sedes', () => {
    expect(filtroSedesActivo({ todas: true, editar: [], ver: [] })).toBeUndefined();
    expect(filtroSedesActivo(acceso)).toEqual({ idSede: { in: [1, 2] } });
    expect(filtroSedesActivo({ todas: false, editar: [], ver: [] })).toEqual({ idSede: { in: [] } });
  });
  it('solo lectura: Ver, ajena y sin sede; no la propia ni admin', () => {
    expect(esSoloLectura(acceso, 1)).toBe(false);
    expect(esSoloLectura(acceso, 2)).toBe(true);
    expect(esSoloLectura(acceso, 9)).toBe(true);
    expect(esSoloLectura(acceso, null)).toBe(true);
    expect(esSoloLectura({ todas: true, editar: [], ver: [] }, null)).toBe(false);
  });
  it('exigirSedeEditable lanza 403 en Ver o sede ajena', () => {
    expect(() => exigirSedeEditable(acceso, 1)).not.toThrow();
    expect(() => exigirSedeEditable(acceso, 2)).toThrow(ForbiddenException);
    expect(() => exigirSedeEditable(acceso, 9)).toThrow(ForbiddenException);
  });
});

describe('SedesAccesoService.guardar', () => {
  const nivel2 = { rol: { nombre: 'TECNICO_II' } };

  it('la sede principal es obligatoria', async () => {
    const { service } = crear(nivel2);
    await expect(service.guardar(5, { idSedePrincipal: null, coberturas: [] })).rejects.toThrow(BadRequestException);
  });

  it('solo el nivel 2 admite coberturas', async () => {
    const { service } = crear({ rol: { nombre: 'TECNICO' } });
    await expect(service.guardar(5, { idSedePrincipal: 1, coberturas: [{ idSede: 2, nivel: 'VER' }] })).rejects.toThrow(/nivel 2/);
  });

  it('rechaza roles sin sede (administradores, invitado)', async () => {
    const { service } = crear({ rol: { nombre: 'ADMIN_ACTIVOS_TI' } });
    await expect(service.guardar(5, { idSedePrincipal: 1, coberturas: [] })).rejects.toThrow(BadRequestException);
  });

  it('rechaza cobertura repetida, igual a la principal o con fecha pasada', async () => {
    const { service } = crear(nivel2);
    await expect(service.guardar(5, { idSedePrincipal: 1, coberturas: [{ idSede: 2, nivel: 'VER' }, { idSede: 2, nivel: 'EDITAR' }] })).rejects.toThrow(/repetirse/);
    await expect(service.guardar(5, { idSedePrincipal: 1, coberturas: [{ idSede: 1, nivel: 'VER' }] })).rejects.toThrow(/principal/);
    await expect(
      service.guardar(5, { idSedePrincipal: 1, coberturas: [{ idSede: 2, nivel: 'VER', fechaFin: PASADO.toISOString() }] }),
    ).rejects.toThrow(/futura/);
  });

  it('rechaza sedes inexistentes o inactivas', async () => {
    const { service } = crear(nivel2, { sede: { count: jest.fn(async () => 1) } });
    await expect(service.guardar(5, { idSedePrincipal: 1, coberturas: [{ idSede: 2, nivel: 'VER' }] })).rejects.toThrow(/inactiva/);
  });

  it('guarda principal y reemplaza las coberturas en una sola transacción', async () => {
    const { service, prisma } = crear({ ...nivel2, id: 5, sede: null, sedesCobertura: [] });
    await service.guardar(5, { idSedePrincipal: 1, coberturas: [{ idSede: 2, nivel: 'EDITAR', fechaFin: FUTURO.toISOString() }] });
    expect(prisma.usuarioSistema.update).toHaveBeenCalledWith({ where: { id: 5 }, data: { idSede: 1 } });
    expect(prisma.usuarioSedeCobertura.deleteMany).toHaveBeenCalledWith({ where: { idUsuario: 5 } });
    expect(prisma.usuarioSedeCobertura.createMany).toHaveBeenCalledWith({
      data: [{ idUsuario: 5, idSede: 2, nivel: 'EDITAR', fechaFin: expect.any(Date) }],
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
