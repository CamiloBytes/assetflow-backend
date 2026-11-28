import { TrasladosModule } from './modules/traslados/traslados.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { HttpsGuard } from './common/guards/https.guard';
import { CambiosTiempoRealInterceptor } from './common/interceptors/cambios-tiempo-real.interceptor';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validate } from './config/env.validation';
import { PrismaModule } from './prisma/prisma.module';
import { CommonDomainModule } from './modules/common/common-domain.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';

import { AuthModule } from './modules/auth/auth.module';
import { UsuariosModule } from './modules/usuarios/usuarios.module';
import { PermisosModule } from './modules/permisos/permisos.module';
import { RolesModule } from './modules/roles/roles.module';
import { AreasModule } from './modules/areas/areas.module';
import { EmpleadosModule } from './modules/empleados/empleados.module';
import { ProveedoresModule } from './modules/proveedores/proveedores.module';
import { LotesComprasModule } from './modules/lotes-compras/lotes-compras.module';
import { CategoriasActivoModule } from './modules/categorias-activo/categorias-activo.module';
import { EstadosModule } from './modules/estados/estados.module';
import { TiposActivoModule } from './modules/tipos-activo/tipos-activo.module';
import { ActivosModule } from './modules/activos/activos.module';
import { AsignacionesModule } from './modules/asignaciones/asignaciones.module';
import { AsignacionesTemporalesModule } from './modules/asignaciones-temporales/asignaciones-temporales.module';
import { ActasModule } from './modules/actas/actas.module';
import { ActasGeneradorModule } from './modules/actas-generador/actas-generador.module';
import { SolicitudesModule } from './modules/solicitudes/solicitudes.module';
import { CasosUnidadAjenaModule } from './modules/casos-unidad-ajena/casos-unidad-ajena.module';
import { IdentificacionesPendientesModule } from './modules/identificaciones-pendientes/identificaciones-pendientes.module';
import { HistorialActivosModule } from './modules/historial-activos/historial-activos.module';
import { EstadisticasModule } from './modules/estadisticas/estadisticas.module';
import { DiademasModule } from './modules/diademas/diademas.module';
import { ReservasActivoModule } from './modules/reservas-activo/reservas-activo.module';
import { LicenciasModule } from './modules/licencias/licencias.module';
import { NotificacionesModule } from './modules/notificaciones/notificaciones.module';
import { HealthModule } from './modules/health/health.module';
import { SedesModule } from './modules/sedes/sedes.module';
import { MailModule } from './shared/mail/mail.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate }),

    // Rate limiting global: 100 requests/min por IP como default razonable.
    // Endpoints sensibles (login) usan @Throttle propio y más restrictivo.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),

    // Habilita @Cron/@Interval en toda la app. Primer uso: LicenciasVencimientosTask.
    ScheduleModule.forRoot(),

    PrismaModule,
    TrasladosModule,
    MailModule,
    CommonDomainModule,

    AuthModule,
    UsuariosModule,
    RolesModule,
    PermisosModule,
    AreasModule,
    EmpleadosModule,
    ProveedoresModule,
    LotesComprasModule,
    CategoriasActivoModule,
    EstadosModule,
    TiposActivoModule,
    ActivosModule,
    AsignacionesModule,
    AsignacionesTemporalesModule,
    ActasModule,
    ActasGeneradorModule,
    SolicitudesModule,
    CasosUnidadAjenaModule,
    IdentificacionesPendientesModule,
    HistorialActivosModule,
    EstadisticasModule,
    DiademasModule,
    ReservasActivoModule,
    LicenciasModule,
    NotificacionesModule,
    HealthModule,
    SedesModule,
  ],
  providers: [
    // Orden de guards globales: primero autentica (JWT), luego autoriza (roles).
    // Primero el transporte: nada (ni el login) se procesa si la petición no llegó cifrada.
    { provide: APP_GUARD, useClass: HttpsGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: CambiosTiempoRealInterceptor },
  ],
})
export class AppModule {}
