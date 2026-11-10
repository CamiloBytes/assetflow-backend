import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CONFIG_DISPOSITIVO, TipoDispositivo } from '../../common/constants/categorias-activo.constant';
import { paginarConsulta } from '../../common/pagination/paginacion.util';
import { PrismaService } from '../../prisma/prisma.service';
import { ListarLotesQueryDto } from './dto/listar-lotes-query.dto';

@Injectable()
export class LotesComprasService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lista lotes. `tipoDispositivo` separa los lotes de Diademas y de YubiKey (se decide por la
   * categoría de sus activos). Cada lote trae `tipoDispositivo` (null si no es de ninguno de los dos).
   */
  findAll(q?: ListarLotesQueryDto) {
    const where: Prisma.LoteCompraWhereInput = q?.tipoDispositivo
      ? { activos: { some: { categoria: { nombreCategoria: CONFIG_DISPOSITIVO[q.tipoDispositivo].nombreCategoria } } } }
      : {};
    return paginarConsulta(
      q,
      () => this.prisma.loteCompra.count({ where }),
      async (rango) => {
        const lotes = await this.prisma.loteCompra.findMany({
          where,
          include: { proveedor: true, activos: { include: { categoria: { select: { nombreCategoria: true } } } } },
          orderBy: { fechaIngreso: 'desc' },
          ...rango,
        });
        return lotes.map((l) => ({ ...l, tipoDispositivo: this.tipoDelLote(l.activos.map((a) => a.categoria.nombreCategoria)) }));
      },
    );
  }

  private tipoDelLote(categorias: string[]): TipoDispositivo | null {
    const tipos = Object.values(TipoDispositivo) as TipoDispositivo[];
    return tipos.find((t) => categorias.includes(CONFIG_DISPOSITIVO[t].nombreCategoria)) ?? null;
  }
}
