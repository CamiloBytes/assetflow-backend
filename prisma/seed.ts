import { PrismaClient, RolNombre, EstadoActivo } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  // ---- Roles ----
  const roles = [
    { nombre: RolNombre.ADMIN_SISTEMA, descripcion: 'Administra cuentas, accesos y roles de la plataforma' },
    { nombre: RolNombre.ADMIN_ACTIVOS_TI, descripcion: 'Administra el inventario de activos de TI y resuelve solicitudes' },
    { nombre: RolNombre.TECNICO, descripcion: 'Realiza asignaciones y devoluciones diarias de activos' },
    { nombre: RolNombre.INVITADO, descripcion: 'Acceso de solo lectura/consulta, sin permisos de creación o edición' },
  ];

  for (const rol of roles) {
    await prisma.rol.upsert({
      where: { nombre: rol.nombre },
      update: {},
      create: rol,
    });
  }

  // ---- Estados de activo ----
  const estados = Object.values(EstadoActivo);
  for (const nombreEstado of estados) {
    await prisma.estado.upsert({
      where: { nombreEstado },
      update: {},
      create: { nombreEstado },
    });
  }

  // ---- Usuario administrador inicial ----
  const adminRol = await prisma.rol.findUniqueOrThrow({ where: { nombre: RolNombre.ADMIN_SISTEMA } });
  const passwordInicial = process.env.SEED_ADMIN_PASSWORD ?? 'CambiaEstaClave123!';
  const passwordHash = await bcrypt.hash(passwordInicial, 12);

  await prisma.usuarioSistema.upsert({
    where: { email: 'admin@tuempresa.com' },
    update: {},
    create: {
      email: 'admin@tuempresa.com',
      passwordHash,
      idRol: adminRol.id,
    },
  });

  console.log('Seed completado. Roles, estados y usuario admin inicial creados.');
  console.log(`Usuario admin: admin@tuempresa.com | Password: ${passwordInicial} (cámbiala al primer login)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
