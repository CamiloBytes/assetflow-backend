import { PrismaClient, RolNombre, EstadoActivo } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  // ---- Roles ----
  const roles = [
    { nombre: RolNombre.ADMIN_SISTEMA, descripcion: 'Administra cuentas, accesos y roles de la plataforma' },
    { nombre: RolNombre.ADMIN_ACTIVOS_TI, descripcion: 'Administra el inventario de activos de TI y resuelve solicitudes' },
    { nombre: RolNombre.TECNICO, descripcion: 'Realiza asignaciones y devoluciones diarias de activos' },
    {
      nombre: RolNombre.TECNICO_II,
      descripcion:
        'Aprobación de primer nivel de bajas/descuentos/revisiones generadas por devoluciones irregulares; mismos permisos operativos que TECNICO',
    },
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

  // ---- Usuario administrador inicial (ADMIN_SISTEMA) ----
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

  // ---- Un usuario de prueba por cada rol (credenciales conocidas para probar permisos) ----
  // Contraseña única y compartida entre estas cuentas de prueba (distinta de la del admin
  // inicial de arriba). No reemplaza cuentas reales ya existentes: son cuentas nuevas,
  // claramente identificadas como "seed", con correo propio por rol.
  const passwordSeedUsuarios = process.env.SEED_USERS_PASSWORD ?? 'Seed2026!';
  const passwordHashSeedUsuarios = await bcrypt.hash(passwordSeedUsuarios, 12);

  const usuariosPorRol: { rol: RolNombre; email: string; nombre: string; documento: string }[] = [
    { rol: RolNombre.ADMIN_SISTEMA, email: 'seed.admin-sistema@aqiassesflow.local', nombre: 'Seed Admin Sistema', documento: '1000000001' },
    { rol: RolNombre.ADMIN_ACTIVOS_TI, email: 'seed.admin-activos@aqiassesflow.local', nombre: 'Seed Admin Activos TI', documento: '1000000002' },
    { rol: RolNombre.TECNICO, email: 'seed.tecnico@aqiassesflow.local', nombre: 'Seed Técnico', documento: '1000000003' },
    { rol: RolNombre.TECNICO_II, email: 'seed.tecnico2@aqiassesflow.local', nombre: 'Seed Técnico II', documento: '1000000004' },
    { rol: RolNombre.INVITADO, email: 'seed.invitado@aqiassesflow.local', nombre: 'Seed Invitado', documento: '1000000005' },
  ];

  for (const u of usuariosPorRol) {
    const rol = await prisma.rol.findUniqueOrThrow({ where: { nombre: u.rol } });
    await prisma.usuarioSistema.upsert({
      where: { email: u.email },
      update: { documento: u.documento },
      create: {
        email: u.email,
        nombre: u.nombre,
        documento: u.documento,
        passwordHash: passwordHashSeedUsuarios,
        idRol: rol.id,
      },
    });
  }

  console.log('Seed completado. Roles, estados, usuario admin inicial y usuarios de prueba por rol creados.');
  console.log(`Usuario admin inicial: admin@tuempresa.com | Password: ${passwordInicial} (cámbiala al primer login)`);
  console.log(`Usuarios de prueba por rol (password compartida: ${passwordSeedUsuarios}):`);
  for (const u of usuariosPorRol) {
    console.log(`  - ${u.rol}: ${u.email}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
