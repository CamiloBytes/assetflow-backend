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
  // No hay contraseña por defecto: si no se define SEED_ADMIN_PASSWORD el seed aborta. Con una
  // contraseña fija en el repositorio, cualquiera con acceso al código podía entrar como
  // administrador en cualquier despliegue recién sembrado.
  const adminRol = await prisma.rol.findUniqueOrThrow({ where: { nombre: RolNombre.ADMIN_SISTEMA } });
  const emailAdmin = process.env.SEED_ADMIN_EMAIL?.trim() || 'admin@tuempresa.com';
  const passwordInicial = process.env.SEED_ADMIN_PASSWORD;

  if (!passwordInicial || passwordInicial.length < 12) {
    throw new Error(
      'SEED_ADMIN_PASSWORD es obligatoria y debe tener al menos 12 caracteres. ' +
        'El seed no crea el usuario administrador con una contraseña por defecto.',
    );
  }
  const passwordHash = await bcrypt.hash(passwordInicial, 12);

  await prisma.usuarioSistema.upsert({
    where: { email: emailAdmin },
    update: {},
    create: {
      email: emailAdmin,
      passwordHash,
      idRol: adminRol.id,
    },
  });

  // ---- Usuarios de prueba por rol ----
  // Son cuentas de un solo rol para probar permisos. Solo se crean fuera de producción y solo si
  // SEED_USERS_PASSWORD está definida: en producción una cuenta con contraseña conocida en git es
  // una puerta de entrada de administrador, no una comodidad de desarrollo.
  const esProduccion = process.env.NODE_ENV === 'production';
  const passwordSeedUsuarios = process.env.SEED_USERS_PASSWORD;
  const usuariosPorRol: { rol: RolNombre; email: string; nombre: string; documento: string }[] = [
    { rol: RolNombre.ADMIN_SISTEMA, email: 'admin-sistema@aqiassesflow.local', nombre: 'Seed Admin Sistema', documento: '1000000001' },
    { rol: RolNombre.ADMIN_ACTIVOS_TI, email: 'admin-activos@aqiassesflow.local', nombre: 'Seed Admin Activos TI', documento: '1000000002' },
    { rol: RolNombre.TECNICO, email: 'tecnico@aqiassesflow.local', nombre: 'Seed Técnico', documento: '1000000003' },
    { rol: RolNombre.TECNICO_II, email: 'tecnico2@aqiassesflow.local', nombre: 'Seed Técnico II', documento: '1000000004' },
    { rol: RolNombre.INVITADO, email: 'invitado@aqiassesflow.local', nombre: 'Seed Invitado', documento: '1000000005' },
  ];

  const crearUsuariosDePrueba = !esProduccion && Boolean(passwordSeedUsuarios && passwordSeedUsuarios.length >= 12);

  if (crearUsuariosDePrueba) {
    const passwordHashSeedUsuarios = await bcrypt.hash(passwordSeedUsuarios as string, 12);

    for (const u of usuariosPorRol) {
      const rol = await prisma.rol.findUniqueOrThrow({ where: { nombre: u.rol } });
      await prisma.usuarioSistema.upsert({
        // Por documento (único y fijo): si el correo de la cuenta de prueba cambió entre versiones del
        // seed, se actualiza la fila existente en vez de chocar con la restricción de documento.
        where: { documento: u.documento },
        update: { email: u.email },
        create: {
          email: u.email,
          nombre: u.nombre,
          documento: u.documento,
          passwordHash: passwordHashSeedUsuarios,
          idRol: rol.id,
        },
      });
    }
  }

  // Nunca se imprimen contraseñas: el log de arranque es un registro persistente y suele terminar
  // en agregadores de logs. Se indica de dónde sacar la credencial.
  console.log('Seed completado. Roles, estados y usuario administrador inicial creados.');
  console.log(`Usuario admin inicial: ${emailAdmin} | contraseña: la de SEED_ADMIN_PASSWORD (cámbiala al primer login)`);
  if (crearUsuariosDePrueba) {
    console.log('Usuarios de prueba por rol creados (contraseña compartida: SEED_USERS_PASSWORD):');
    for (const u of usuariosPorRol) {
      console.log(`  - ${u.rol}: ${u.email}`);
    }
  } else if (esProduccion) {
    console.log('Usuarios de prueba por rol: omitidos por estar en producción.');
  } else {
    console.log('Usuarios de prueba por rol: omitidos. Define SEED_USERS_PASSWORD (mínimo 12 caracteres) para crearlos.');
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
