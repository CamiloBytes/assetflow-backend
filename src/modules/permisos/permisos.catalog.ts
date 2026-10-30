import { RolNombre } from '../../common/enums/rol.enum';

/**
 * Capacidades que ADMIN_SISTEMA concede o quita por rol (se aplican con `@Permiso`). `porDefecto` se siembra solo con `rol_permisos` vacía.
 * Gestión de usuarios, permisos y sync RRHH quedan fuera: siempre solo ADMIN_SISTEMA, para que nadie pierda acceso a editar permisos.
 */
const { ADMIN_SISTEMA: AS, ADMIN_ACTIVOS_TI: AA, TECNICO: T, TECNICO_II: T2 } = RolNombre;

export interface CapacidadDef {
  clave: string;
  grupo: string;
  etiqueta: string;
  porDefecto: RolNombre[];
}

export const CATALOGO_PERMISOS: CapacidadDef[] = [
  { clave: 'ASIGNACIONES_CREAR', grupo: 'Asignaciones y actas', etiqueta: 'Crear asignaciones', porDefecto: [T, T2, AA] },
  { clave: 'ASIGNACIONES_DEVOLVER', grupo: 'Asignaciones y actas', etiqueta: 'Registrar devoluciones y cambios de unidad', porDefecto: [T, T2, AA] },
  { clave: 'ACTAS_GENERAR', grupo: 'Asignaciones y actas', etiqueta: 'Generar y descargar actas', porDefecto: [AS, AA, T, T2] },
  { clave: 'ACTAS_LISTAR', grupo: 'Asignaciones y actas', etiqueta: 'Ver el listado de todas las actas', porDefecto: [AA] },
  { clave: 'ASIGNACIONES_APROBAR_TEMPORAL', grupo: 'Asignaciones y actas', etiqueta: 'Aprobar/rechazar asignaciones temporales', porDefecto: [AA, AS] },
  { clave: 'ASIGNACIONES_TEMPORALES_GESTIONAR', grupo: 'Asignaciones y actas', etiqueta: 'Cargar asignaciones temporales por grupo', porDefecto: [T, T2, AA] },
  { clave: 'ASIGNACIONES_TEMPORALES_VER', grupo: 'Asignaciones y actas', etiqueta: 'Ver cargas de asignaciones temporales', porDefecto: [T, T2, AA, AS] },

  { clave: 'ACTIVOS_CREAR', grupo: 'Inventario', etiqueta: 'Crear activos y lotes de activos', porDefecto: [AA] },
  { clave: 'DIADEMAS_CREAR', grupo: 'Inventario', etiqueta: 'Crear diademas y lotes de diademas', porDefecto: [AA] },
  { clave: 'DIADEMAS_IMPORTAR', grupo: 'Inventario', etiqueta: 'Importar diademas desde Excel', porDefecto: [AA] },
  { clave: 'DIADEMAS_REPORTAR_REAPARICION', grupo: 'Inventario', etiqueta: 'Reportar reaparición de diademas', porDefecto: [T2, AA] },
  { clave: 'DIADEMAS_CARGA_HISTORICA', grupo: 'Inventario', etiqueta: 'Ejecutar y consultar la carga histórica de diademas desde Excel', porDefecto: [AS] },
  { clave: 'CATEGORIAS_ACTIVO_CREAR', grupo: 'Inventario', etiqueta: 'Crear categorías de activo', porDefecto: [AS, AA] },
  { clave: 'TIPOS_ACTIVO_CREAR', grupo: 'Inventario', etiqueta: 'Crear tipos de activo', porDefecto: [AA] },
  { clave: 'CHECKLIST_SEDE_OPERAR', grupo: 'Inventario', etiqueta: 'Operar checklist de inventario por sede', porDefecto: [T, T2, AA, AS] },
  { clave: 'CHECKLIST_SEDE_ANULAR', grupo: 'Inventario', etiqueta: 'Anular verificaciones de inventario', porDefecto: [AA, AS] },

  { clave: 'SOLICITUDES_CREAR', grupo: 'Bajas y descuentos', etiqueta: 'Crear solicitudes', porDefecto: [T, T2, AA] },
  { clave: 'SOLICITUDES_VER_COLAS', grupo: 'Bajas y descuentos', etiqueta: 'Ver las colas de solicitudes', porDefecto: [T2, AA] },
  { clave: 'SOLICITUDES_APROBAR_NIVEL1', grupo: 'Bajas y descuentos', etiqueta: 'Revisar solicitudes (Nivel 1)', porDefecto: [T2] },
  { clave: 'SOLICITUDES_APROBAR_FINAL', grupo: 'Bajas y descuentos', etiqueta: 'Aprobar/rechazar solicitudes (decisión final)', porDefecto: [AA] },
  { clave: 'SOLICITUDES_VER_HISTORIAL', grupo: 'Bajas y descuentos', etiqueta: 'Ver el historial de solicitudes resueltas', porDefecto: [AA, AS] },
  { clave: 'CASOS_UNIDAD_AJENA_VER', grupo: 'Bajas y descuentos', etiqueta: 'Ver los casos de unidad distinta a la asignada', porDefecto: [T2, AA, AS] },
  { clave: 'CASOS_UNIDAD_AJENA_RESOLVER', grupo: 'Bajas y descuentos', etiqueta: 'Resolver los casos de unidad distinta a la asignada', porDefecto: [AA] },
  { clave: 'IDENTIFICACIONES_VER', grupo: 'Bajas y descuentos', etiqueta: 'Ver las unidades recibidas sin identificar', porDefecto: [T2, AA, AS] },
  { clave: 'IDENTIFICACIONES_RESOLVER', grupo: 'Bajas y descuentos', etiqueta: 'Confirmar o descartar la identidad de una unidad recibida sin placa', porDefecto: [T2, AA] },
  { clave: 'DESCUENTOS_VER_ANALISIS', grupo: 'Bajas y descuentos', etiqueta: 'Ver el análisis de descuentos', porDefecto: [AA, AS] },
  { clave: 'EMPLEADOS_INACTIVOS_VER_DETALLE', grupo: 'Bajas y descuentos', etiqueta: 'Ver retirados con activos pendientes', porDefecto: [AA, AS] },

  { clave: 'EMPLEADOS_CREAR', grupo: 'Colaboradores', etiqueta: 'Registrar colaboradores', porDefecto: [AS, AA] },
  { clave: 'EMPLEADOS_TEMPORALES_VER', grupo: 'Colaboradores', etiqueta: 'Ver contrataciones detectadas', porDefecto: [AA, AS] },

  { clave: 'LICENCIAS_GESTIONAR', grupo: 'Licencias', etiqueta: 'Crear, editar, asignar y renovar licencias', porDefecto: [AA, AS] },

  { clave: 'PROVEEDORES_CREAR', grupo: 'Catálogos', etiqueta: 'Crear proveedores', porDefecto: [AA] },
  { clave: 'PROVEEDORES_GESTIONAR', grupo: 'Catálogos', etiqueta: 'Administrar proveedores (editar, activar/desactivar)', porDefecto: [AA] },
  { clave: 'AREAS_CREAR', grupo: 'Catálogos', etiqueta: 'Crear áreas', porDefecto: [AS] },
  { clave: 'SEDES_ADMINISTRAR', grupo: 'Catálogos', etiqueta: 'Registrar sedes y alias', porDefecto: [AA, AS] },

  { clave: 'PERFIL_FIRMA', grupo: 'Perfil', etiqueta: 'Tener firma propia en el perfil', porDefecto: [AS, AA, T, T2] },
];

export const CLAVES_PERMISOS = new Set(CATALOGO_PERMISOS.map((c) => c.clave));
