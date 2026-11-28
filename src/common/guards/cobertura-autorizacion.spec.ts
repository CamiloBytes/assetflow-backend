import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { CATALOGO_PERMISOS, rolPuedeRecibir } from '../../modules/permisos/permisos.catalog';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PERMISO_KEY } from '../decorators/permiso.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';

/**
 * Sin @Roles/@Permiso, RolesGuard deja pasar a cualquier usuario autenticado (incluido INVITADO).
 * Para lecturas es lo esperado; para mutaciones tiene que ser una decisión explícita, así que
 * este test falla si aparece un handler POST/PUT/PATCH/DELETE sin protección que no esté aquí.
 *
 * Cada entrada opera únicamente sobre el usuario del JWT (nunca sobre un id enviado por el cliente).
 */
const MUTACIONES_SOLO_AUTENTICADAS = new Set([
  'AuthController.logout',
  'NotificacionesController.marcarLeida', // verifica idUsuario de la notificación
  'NotificacionesController.marcarTodasLeidas', // updateMany filtrado por idUsuario
  'ProfileController.actualizar', // actualiza el perfil del usuario del JWT
]);

const METODOS_MUTADORES = new Set([RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE]);

function archivosController(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return archivosController(ruta);
    return nombre.endsWith('.controller.ts') ? [ruta] : [];
  });
}

describe('Cobertura de autorización de los controllers', () => {
  const controllers = archivosController(join(__dirname, '../../modules')).flatMap((archivo) =>
    Object.values(require(archivo) as Record<string, unknown>).filter(
      (exportado): exportado is new (...args: never[]) => object =>
        typeof exportado === 'function' && Reflect.getMetadata(PATH_METADATA, exportado) !== undefined,
    ),
  );

  it('encuentra los controllers', () => {
    expect(controllers.length).toBeGreaterThan(20);
  });

  it('toda mutación declara @Roles, @Permiso o @Public (o está en la lista explícita)', () => {
    const sinProteccion: string[] = [];
    const permitidasUsadas = new Set<string>();

    for (const controller of controllers) {
      const protoCtrl = controller.prototype as Record<string, unknown>;
      for (const nombre of Object.getOwnPropertyNames(protoCtrl)) {
        const handler = protoCtrl[nombre];
        if (nombre === 'constructor' || typeof handler !== 'function') continue;
        const metodo = Reflect.getMetadata(METHOD_METADATA, handler);
        if (metodo === undefined || !METODOS_MUTADORES.has(metodo)) continue;

        const protegido = [ROLES_KEY, PERMISO_KEY, IS_PUBLIC_KEY].some(
          (clave) => Reflect.getMetadata(clave, handler) !== undefined || Reflect.getMetadata(clave, controller) !== undefined,
        );
        const id = `${controller.name}.${nombre}`;
        if (protegido) continue;
        if (MUTACIONES_SOLO_AUTENTICADAS.has(id)) {
          permitidasUsadas.add(id);
          continue;
        }
        sinProteccion.push(id);
      }
    }

    expect(sinProteccion).toEqual([]);
    // Evita que la lista de excepciones acumule entradas muertas tras un refactor.
    expect([...MUTACIONES_SOLO_AUTENTICADAS].filter((id) => !permitidasUsadas.has(id))).toEqual([]);
  });

  /** Handlers con @Permiso, con los roles que su @Roles (de handler o de clase) admite. */
  function handlersConPermiso() {
    const resultado: { id: string; clave: string; roles: string[] | undefined }[] = [];
    for (const controller of controllers) {
      const proto = controller.prototype as Record<string, unknown>;
      for (const nombre of Object.getOwnPropertyNames(proto)) {
        const handler = proto[nombre];
        if (nombre === 'constructor' || typeof handler !== 'function') continue;
        const clave = Reflect.getMetadata(PERMISO_KEY, handler) ?? Reflect.getMetadata(PERMISO_KEY, controller);
        if (clave === undefined) continue;
        const roles = Reflect.getMetadata(ROLES_KEY, handler) ?? Reflect.getMetadata(ROLES_KEY, controller);
        resultado.push({ id: `${controller.name}.${nombre}`, clave, roles });
      }
    }
    return resultado;
  }

  it('todo @Permiso existe en el catálogo y sus roles por defecto caben en el techo', () => {
    const catalogo = new Map(CATALOGO_PERMISOS.map((c) => [c.clave, c]));
    const problemas: string[] = [];
    for (const h of handlersConPermiso()) {
      const def = catalogo.get(h.clave);
      if (!def) {
        problemas.push(`${h.id}: ${h.clave} no está en el catálogo`);
        continue;
      }
      const fuera = def.porDefecto.filter((rol) => !rolPuedeRecibir(rol, h.clave));
      if (fuera.length) problemas.push(`${h.id}: ${h.clave} se siembra a [${fuera.join(', ')}], fuera del techo`);
    }
    expect(problemas).toEqual([]);
  });

  it('solo nivel 2 o administrador de activos pueden verificar traslados', () => {
    expect(rolPuedeRecibir('ADMIN_SISTEMA', 'TRASLADOS_VERIFICAR')).toBe(false);
    expect(rolPuedeRecibir('TECNICO', 'TRASLADOS_VERIFICAR')).toBe(false);
    expect(rolPuedeRecibir('TECNICO_II', 'TRASLADOS_VERIFICAR')).toBe(true);
    expect(rolPuedeRecibir('ADMIN_ACTIVOS_TI', 'TRASLADOS_VERIFICAR')).toBe(true);
  });

  it('las capacidades del catálogo se usan en algún handler (sin entradas muertas)', () => {
    const usadas = new Set(handlersConPermiso().map((h) => h.clave));
    expect(CATALOGO_PERMISOS.map((c) => c.clave).filter((c) => !usadas.has(c))).toEqual([]);
  });
});
