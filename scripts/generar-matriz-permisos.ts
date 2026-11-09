/**
 * Genera docs/manuales/matriz-permisos.md a partir de src/modules/permisos/permisos.catalog.ts,
 * para que la matriz del manual nunca se desactualice. Uso: pnpm exec ts-node -T scripts/generar-matriz-permisos.ts
 */
import { writeFileSync } from 'fs';
import { join } from 'path';
import { RolNombre } from '../src/common/enums/rol.enum';
import { CATALOGO_PERMISOS } from '../src/modules/permisos/permisos.catalog';

const ROLES: { rol: RolNombre; corto: string }[] = [
  { rol: RolNombre.TECNICO, corto: 'Téc. N1' },
  { rol: RolNombre.TECNICO_II, corto: 'Téc. N2' },
  { rol: RolNombre.ADMIN_ACTIVOS_TI, corto: 'Admin. Activos' },
  { rol: RolNombre.ADMIN_SISTEMA, corto: 'Admin. Sistema' },
  { rol: RolNombre.INVITADO, corto: 'Invitado' },
];

const grupos = [...new Set(CATALOGO_PERMISOS.map((c) => c.grupo))];
let md = `# Matriz de permisos por rol

> **Archivo generado automáticamente** desde \`src/modules/permisos/permisos.catalog.ts\`
> (\`pnpm exec ts-node -T scripts/generar-matriz-permisos.ts\`). No se edita a mano.

Muestra los permisos **por defecto** de cada rol. El **Administrador del Sistema** puede cambiarlos en
*Roles y permisos* (y quitarle capacidades a un usuario concreto), así que lo que ve un usuario puede ser
menos de lo que indica esta tabla. Para saber qué puede hacer una persona hoy, revise *Roles y permisos*.

Leyenda: ✅ lo tiene por defecto · — no lo tiene · 🔒 **sensible**: solo se puede dar a los roles marcados ✅,
nunca extender a otros (aprobar, resolver, anular, carga histórica). **Invitado** nunca recibe ninguna capacidad.

`;
for (const g of grupos) {
  md += `## ${g}\n\n| Qué permite | ${ROLES.map((r) => r.corto).join(' | ')} |\n|---|${ROLES.map(() => ':-:').join('|')}|\n`;
  for (const c of CATALOGO_PERMISOS.filter((x) => x.grupo === g)) {
    const celdas = ROLES.map((r) => ((c.porDefecto as string[]).includes(r.rol) ? '✅' : '—'));
    md += `| ${c.etiqueta}${c.sensible ? ' 🔒' : ''} | ${celdas.join(' | ')} |\n`;
  }
  md += '\n';
}
md += `## Siempre solo del Administrador del Sistema

No dependen del catálogo ni se pueden delegar, para que nadie pierda el acceso a gestionar permisos:

- Crear y administrar usuarios y asignarles rol.
- Cambiar los permisos de un rol o de un usuario (*Roles y permisos*).
- Sincronizar empleados con la base de empleados.

## Consulta (lectura)

Todos los roles, incluido **Invitado**, pueden consultar el Panel de Control, el inventario, las estadísticas y las
compras recomendadas. Invitado no puede crear, modificar, aprobar ni descargar documentos de gestión.
`;
writeFileSync(join(__dirname, '..', 'docs', 'manuales', 'matriz-permisos.md'), md);
console.log('docs/manuales/matriz-permisos.md generado');
