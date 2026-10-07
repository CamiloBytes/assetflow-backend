import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SedesService } from './sedes.service';
import {
  EstadoChecklistSede,
  ResultadoItemChecklist,
  TipoItemChecklistSede,
  Prisma,
} from '@prisma/client';
import { CrearSedeDto } from './dto/crear-sede.dto';
import { CrearChecklistSedeDto } from './dto/checklist-sede.dto';

const prismaMock = {
  sede: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
  sedeAlias: { findFirst: jest.fn(), createMany: jest.fn() },
  checklistSede: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  checklistSedeItem: {
    count: jest.fn(),
    groupBy: jest.fn(),
    upsert: jest.fn(),
  },
  asignacion: { findFirst: jest.fn() },
  $transaction: jest.fn(),
};

describe('SedesService', () => {
  let service: SedesService;
  let prisma: typeof prismaMock;

  beforeEach(() => {
    prisma = { ...prismaMock };
    prisma.$transaction.mockImplementation((cb: any) => cb(prisma));
    service = new SedesService(prisma as unknown as PrismaService);
    jest.clearAllMocks();
  });

  // =========================================================================
  // Catálogo y resolución de aliases
  // =========================================================================

  describe('resolverSede', () => {
    it('resuelve por código canónico sin distinguir mayúsculas', async () => {
      prisma.sede.findFirst.mockResolvedValue({ id: 3, codigo: '77-2', nombre: 'Tobérín' });

      await expect(service.resolverSede(' 77-2 ')).resolves.toEqual({ id: 3, codigo: '77-2', nombre: 'Tobérín' });
      expect(prisma.sede.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ OR: expect.any(Array) }) }),
      );
    });

    it('resuelve por alias cuando el código no coincide (dato histórico de Excel)', async () => {
      prisma.sede.findFirst.mockResolvedValue(null);
      prisma.sedeAlias.findFirst.mockResolvedValue({ sede: { id: 1, codigo: '77-1', nombre: 'Tobérín' } });

      await expect(service.resolverSede('CALLE 77-1')).resolves.toEqual({ id: 1, codigo: '77-1', nombre: 'Tobérín' });
    });

    it('rechaza una sede desconocida en vez de inventarla', async () => {
      prisma.sede.findFirst.mockResolvedValue(null);
      prisma.sedeAlias.findFirst.mockResolvedValue(null);

      await expect(service.resolverSede('SEDE INVENTADA')).rejects.toThrow(BadRequestException);
      expect(prisma.sede.create).not.toHaveBeenCalled();
    });

    it('rechaza texto vacío', async () => {
      await expect(service.resolverSede('   ')).rejects.toThrow(/obligatoria/);
    });
  });

  describe('ciudades (checklist de ciudades del frontend)', () => {
    const sedes = [
      { id: 1, codigo: '77-1', nombre: 'Calle 77 - 1', ciudad: 'BARRANQUILLA' },
      { id: 2, codigo: '77-2', nombre: 'Calle 77 - 2', ciudad: 'BARRANQUILLA' },
      { id: 3, codigo: 'TOBERIN', nombre: 'Tobérín', ciudad: 'BOGOTA' },
    ];

    it('findCiudades agrupa las sedes activas por ciudad, ordenadas, con su conteo', async () => {
      prisma.sede.findMany.mockResolvedValue(sedes);

      const r = await service.findCiudades();

      expect(r.ciudades.map((c) => c.ciudad)).toEqual(['BARRANQUILLA', 'BOGOTA']);
      expect(r.ciudades[0]).toMatchObject({ ciudad: 'BARRANQUILLA', totalSedes: 2 });
      expect(r.ciudades[1]).toEqual({
        ciudad: 'BOGOTA',
        totalSedes: 1,
        sedes: [{ id: 3, codigo: 'TOBERIN', nombre: 'Tobérín' }],
      });
      expect(r.sedesSinCiudad).toBe(0);
      expect(prisma.sede.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { estado: true } }));
    });

    it('unifica "Bogotá", "BOGOTA" y " bogota " como una sola ciudad y cuenta las sedes sin ciudad aparte', async () => {
      prisma.sede.findMany.mockResolvedValue([
        { id: 1, codigo: 'A', nombre: 'A', ciudad: 'Bogotá' },
        { id: 2, codigo: 'B', nombre: 'B', ciudad: ' bogota ' },
        { id: 3, codigo: 'C', nombre: 'C', ciudad: null },
      ]);

      const r = await service.findCiudades();

      expect(r.ciudades).toHaveLength(1);
      expect(r.ciudades[0]).toMatchObject({ ciudad: 'BOGOTA', totalSedes: 2 });
      expect(r.sedesSinCiudad).toBe(1);
    });

    it('findAll filtra por varias ciudades normalizadas (mayúsculas, sin tildes, sin repetidas)', async () => {
      prisma.sede.findMany.mockResolvedValue([]);

      await service.findAll(false, ['Bogotá', 'barranquilla', 'BOGOTA', '  ']);

      expect(prisma.sede.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { estado: true, ciudad: { in: ['BOGOTA', 'BARRANQUILLA'] } } }),
      );
    });

    it('findAll sin ciudades trae todas las sedes activas, como antes', async () => {
      prisma.sede.findMany.mockResolvedValue([]);

      await service.findAll();

      expect(prisma.sede.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { estado: true } }));
    });
  });

  describe('create', () => {
    it('normaliza el código a mayúsculas y crea el alias del propio código', async () => {
      prisma.sede.findUnique.mockResolvedValue(null);
      prisma.sede.create.mockResolvedValue({ id: 9, codigo: '77-3', nombre: 'Norte' });
      prisma.sedeAlias.createMany.mockResolvedValue({ count: 3 });

      const dto: CrearSedeDto = { codigo: ' 77-3 ', nombre: ' Norte ', ciudad: ' CALI ', alias: ['calle 77-3', '773'] };
      await service.create(dto);

      expect(prisma.sede.create).toHaveBeenCalledWith({
        data: { codigo: '77-3', nombre: 'Norte', ciudad: 'CALI' },
      });
      // El alias del código + los 2 declarados.
      expect(prisma.sedeAlias.createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: [
            { alias: '77-3', idSede: 9 },
            { alias: 'calle 77-3', idSede: 9 },
            { alias: '773', idSede: 9 },
          ],
          skipDuplicates: true,
        }),
      );
    });

    it('no duplica un código ya existente', async () => {
      prisma.sede.findUnique.mockResolvedValue({ id: 1, codigo: '77-1' });

      await expect(service.create({ codigo: '77-1', nombre: 'Tobérín' })).rejects.toThrow(/Ya existe/);
      expect(prisma.sede.create).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // Checklist de inventario
  // =========================================================================

  describe('crearChecklist', () => {
    it('abre con TODOS los ítems del catálogo en PENDIENTE', async () => {
      prisma.sede.findFirst.mockResolvedValue({ id: 1, codigo: '77-1', nombre: 'Tobérín' });
      prisma.asignacion.findFirst.mockResolvedValue(null);
      prisma.checklistSede.create.mockResolvedValue({ id: 5, estado: 'ABIERTO' });

      await service.crearChecklist({ sede: '77-1' } as CrearChecklistSedeDto, 7);

      const arg = prisma.checklistSede.create.mock.calls[0][0] as Prisma.ChecklistSedeCreateArgs;
      expect(arg.data.idSede).toBe(1);
      expect(arg.data.idUsuario).toBe(7);
      // Los ítems los crea el backend desde el enum, no lo que mande el cliente.
      expect((arg.data.items as { create: unknown[] }).create).toHaveLength(Object.values(TipoItemChecklistSede).length);
      expect(JSON.stringify(arg.data)).not.toContain('inventarioCarga');
    });

    it('rechaza enlazar a un código de operación inexistente', async () => {
      prisma.sede.findFirst.mockResolvedValue({ id: 1, codigo: '77-1', nombre: 'Tobérín' });
      prisma.asignacion.findFirst.mockResolvedValue(null);

      await expect(service.crearChecklist({ sede: '77-1', codigoOperacion: 'MOV-2026-999999' }, 7)).rejects.toThrow(
        /No existe ninguna operación/,
      );
      expect(prisma.checklistSede.create).not.toHaveBeenCalled();
    });
  });

  describe('resolverItem', () => {
    const checklistAbierto = { id: 5, estado: EstadoChecklistSede.ABIERTO };

    it('marca EN_PROCESO mientras queden ítems pendientes', async () => {
      prisma.checklistSede.findUnique.mockResolvedValue(checklistAbierto);
      prisma.checklistSedeItem.upsert.mockResolvedValue({ id: 1 });
      prisma.checklistSedeItem.count.mockResolvedValue(3);

      const res = await service.resolverItem(5, TipoItemChecklistSede.INVENTARIO_FISICO_VERIFICADO, { resultado: ResultadoItemChecklist.CUMPLE }, 7);

      expect(res.estadoChecklist).toBe(EstadoChecklistSede.EN_PROCESO);
      expect(prisma.checklistSede.update).toHaveBeenCalledWith({
        where: { id: 5 },
        data: { estado: EstadoChecklistSede.EN_PROCESO },
      });
    });

    it('finaliza solo cuando NO queda ningún ítem PENDIENTE (NO_CUMPLE sí cuenta como decidido)', async () => {
      prisma.checklistSede.findUnique.mockResolvedValue(checklistAbierto);
      prisma.checklistSedeItem.upsert.mockResolvedValue({ id: 1 });
      prisma.checklistSedeItem.count.mockResolvedValue(0);

      const res = await service.resolverItem(
        5,
        TipoItemChecklistSede.ACTIVOS_CON_DANO_FISICO_IDENTIFICADOS,
        { resultado: ResultadoItemChecklist.NO_CUMPLE, cantidadDetectada: 3, observacion: '3 diademas con daño' },
        7,
      );

      expect(res.estadoChecklist).toBe(EstadoChecklistSede.FINALIZADO);
      expect(res.pendientes).toBe(0);
    });

    it('no acepta un hallazgo sin detalle ni cantidad', async () => {
      prisma.checklistSede.findUnique.mockResolvedValue(checklistAbierto);

      await expect(
        service.resolverItem(5, TipoItemChecklistSede.ACTIVOS_SIN_PLACA_IDENTIFICADOS, { resultado: ResultadoItemChecklist.NO_CUMPLE }, 7),
      ).rejects.toThrow(/observación o una cantidad detectada/);
      expect(prisma.checklistSedeItem.upsert).not.toHaveBeenCalled();
    });

    it('no permite tocar un checklist anulado', async () => {
      prisma.checklistSede.findUnique.mockResolvedValue({ id: 5, estado: EstadoChecklistSede.ANULADO });

      await expect(
        service.resolverItem(5, TipoItemChecklistSede.INVENTARIO_FISICO_VERIFICADO, { resultado: ResultadoItemChecklist.CUMPLE }, 7),
      ).rejects.toThrow(/anulado/);
    });
  });

  describe('finalizarChecklist', () => {
    it('cierra con hallazgos cuando todo está decidido', async () => {
      prisma.checklistSede.findUnique.mockResolvedValue({
        id: 5,
        observaciones: null,
        items: [{ tipoItem: TipoItemChecklistSede.INVENTARIO_FISICO_VERIFICADO, resultado: ResultadoItemChecklist.NO_CUMPLE }],
      });
      prisma.checklistSede.update.mockResolvedValue({ id: 5 });

      await service.finalizarChecklist(5, 'Pendiente(repo de mantenimiento)');

      expect(prisma.checklistSede.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { estado: EstadoChecklistSede.FINALIZADO, observaciones: 'Pendiente(repo de mantenimiento)' } }),
      );
    });

    it('no deja "cerrar" una verificación sin mirar', async () => {
      prisma.checklistSede.findUnique.mockResolvedValue({
        id: 5,
        observaciones: null,
        items: [
          { tipoItem: TipoItemChecklistSede.INVENTARIO_FISICO_VERIFICADO, resultado: ResultadoItemChecklist.NO_CUMPLE },
          { tipoItem: TipoItemChecklistSede.DIFERENCIAS_DE_INVENTARIO_REPORTADAS, resultado: ResultadoItemChecklist.PENDIENTE },
        ],
      });

      await expect(service.finalizarChecklist(5)).rejects.toThrow(/quedan 1 ítems sin resolver/);
      expect(prisma.checklistSede.update).not.toHaveBeenCalled();
    });
  });

  describe('anularChecklist', () => {
    it('exige motivo', async () => {
      await expect(service.anularChecklist(5, '  ')).rejects.toThrow(/motivo/);
    });
  });

  describe('estadisticas', () => {
    it('devuelve los totales por tipo de ítem y resultado, sin agregar en memoria', async () => {
      prisma.checklistSedeItem.groupBy.mockResolvedValue([
        { tipoItem: TipoItemChecklistSede.ACTIVOS_CON_DANO_FISICO_IDENTIFICADOS, resultado: ResultadoItemChecklist.NO_CUMPLE, _count: { _all: 4 }, _sum: { cantidadDetectada: 9 } },
      ]);

      const res = await service.estadisticas(1);

      expect(prisma.checklistSedeItem.groupBy).toHaveBeenCalled();
      expect(res).toEqual([
        {
          tipoItem: TipoItemChecklistSede.ACTIVOS_CON_DANO_FISICO_IDENTIFICADOS,
          resultado: ResultadoItemChecklist.NO_CUMPLE,
          cantidadChecklists: 4,
          unidadesDetectadas: 9,
        },
      ]);
    });
  });
});