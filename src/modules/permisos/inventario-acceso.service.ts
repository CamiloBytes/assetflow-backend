import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { SedesAccesoService } from './sedes-acceso.service';

export function exigirSinTraslado(estado: string): void {
  if (['RESERVADO_TRASLADO', 'EN_TRANSITO'].includes(estado)) throw new ConflictException('El activo está comprometido en un traslado.');
}
@Injectable()
export class InventarioAccesoService {
  constructor(private readonly prisma: PrismaService, private readonly sedes: SedesAccesoService) {}
  async filtro(user: AuthenticatedUser, editar = false): Promise<Prisma.ActivoWhereInput> {
    if (['ADMIN_SISTEMA', 'ADMIN_ACTIVOS_TI'].includes(user.rol) || (!editar && user.rol === 'INVITADO')) return {};
    if (!['TECNICO', 'TECNICO_II'].includes(user.rol)) return { id: { in: [] } };
    const acceso = await this.sedes.accesoDe(user.id, user.rol);
    return { idSede: { in: editar ? acceso.editar : [...acceso.editar, ...acceso.ver] } };
  }
  async exigir(user: AuthenticatedUser, id: number, editar = false, tx: Prisma.TransactionClient = this.prisma) {
    const activo = await tx.activo.findFirst({ where: { id, AND: [await this.filtro(user, editar)] }, include: { estado: true } });
    if (!activo) {
      if (editar) throw new ForbiddenException('No puedes operar sobre activos de esta sede.');
      throw new NotFoundException('Activo no encontrado');
    }
    return activo;
  }
  async usuario(id: number, tx: Prisma.TransactionClient = this.prisma): Promise<AuthenticatedUser> {
    const u = await tx.usuarioSistema.findUnique({ where: { id }, select: { id: true, email: true, estado: true, rol: { select: { nombre: true } } } });
    if (!u?.estado) throw new ForbiddenException('Usuario inactivo o inexistente');
    return { id: u.id, email: u.email, rol: u.rol.nombre };
  }
  async estadisticas<T extends object>(filtros: T, user: AuthenticatedUser): Promise<T & { scopeActivo: Prisma.ActivoWhereInput }> {
    return { ...filtros, scopeActivo: await this.filtro(user) };
  }
}
