import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { crearVerificadorOrigen } from './common/middleware/origen-permitido.middleware';
import { listarOrigenesCors } from './common/utils/origenes-cors.util';

// POST /actas-generador/generar recibe hasta dos firmas en base64 (~3MB decodificados cada una,
// ver API_FRONTEND.md sección 16.2.1), ~4MB ya codificadas — muy por encima del límite default
// de Express/body-parser (100kb), que rechazaba el request con "PayloadTooLargeError" antes de
// que llegara siquiera al ValidationPipe. `bodyParser: false` desactiva el parser automático de
// Nest para poder reemplazarlo por uno con este límite explícito (patrón oficial de NestJS).
const LIMITE_BODY_JSON = '15mb';

function obtenerOrigenesCspConnectSrc(config: ConfigService): string[] {
  const origenes = config
    .get<string>('CSP_CONNECT_SRC')
    ?.split(',')
    .map((origen) => origen.trim())
    .filter(Boolean) ?? [];

  return origenes.flatMap((origen) => {
    let url: URL;
    try {
      url = new URL(origen);
    } catch {
      throw new Error(`CSP_CONNECT_SRC contiene un origen inválido: "${origen}"`);
    }

    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash) {
      throw new Error(
        `CSP_CONNECT_SRC solo admite orígenes http(s)/ws(s), sin ruta, query ni hash: "${origen}"`,
      );
    }

    const origenHttp = url.protocol === 'ws:' ? `http://${url.host}` : url.protocol === 'wss:' ? `https://${url.host}` : origen;
    const origenWebSocket = url.protocol === 'http:' ? `ws://${url.host}` : url.protocol === 'https:' ? `wss://${url.host}` : origen;
    return [origenHttp, origenWebSocket];
  });
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { bufferLogs: true, bodyParser: false });
  const config = app.get(ConfigService);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          connectSrc: ["'self'", ...obtenerOrigenesCspConnectSrc(config)],
        },
      },
    }),
  );
  app.use(compression());
  app.use(json({ limit: LIMITE_BODY_JSON }));
  app.use(urlencoded({ extended: true, limit: LIMITE_BODY_JSON }));
  // Necesario para leer las cookies de sesión (aqi_access_token / aqi_refresh_token) en
  // JwtStrategy y en el controller de auth.
  app.use(cookieParser());

  // Sin esto, req.ip es la IP del proxy en todas las peticiones y el ThrottlerGuard global agrupa
  // a todos los usuarios en un mismo cubo: el rate limiting del login deja de proteger y solo
  // produce denegación de servicio para toda la organización. NUNCA se usa `true`, que haría
  // confiar en la cabecera X-Forwarded-For —controlada por el cliente— en lugar de en el proxy.
  const trustProxy = config.get<string>('TRUST_PROXY');
  if (trustProxy) {
    // Express expone la opción en la instancia HTTP; INestApplication no la tipa.
    app.getHttpAdapter().getInstance().set('trust proxy', trustProxy);
    logger.log(`trust proxy configurado con "${trustProxy}"`);
  }

  // `credentials: true` + origen explícito (nunca "*") son obligatorios para que el navegador
  // acepte cookies en requests cross-origin (el frontend corre en otro puerto en desarrollo, y
  // probablemente en otro subdominio en producción).
  const origenesCors = listarOrigenesCors(config.get<string>('CORS_ORIGIN'));
  app.enableCors({ origin: origenesCors, credentials: true });
  // CORS no impide que el navegador ENVÍE una petición que cambia estado, solo que lea la respuesta;
  // esto la corta antes de ejecutarse si el Origin no es el del frontend (ver el middleware).
  app.use(crearVerificadorOrigen(origenesCors));

  // Versionado por URL: /api/v1/activos, etc. Facilita evolucionar la API en las Etapas 2 y 3.
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.setGlobalPrefix('api');

  // Validación estricta de todos los DTOs de entrada.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // elimina propiedades no declaradas en el DTO
      forbidNonWhitelisted: true, // rechaza el request si vienen propiedades extra
      transform: true, // convierte payloads planos a instancias de clase (para @IsX)
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const puerto = config.get<number>('PORT') ?? 3000;
  const nodeEnv = config.get<string>('NODE_ENV') ?? 'development';
  // En producción la superficie de la API no se publica sin credenciales: /api/docs y el JSON
  // OpenAPI enumeran todos los endpoints y el rol que exige cada uno. Para revisarlo en un
  // entorno productivo se define ENABLE_SWAGGER=true de forma explícita y temporal.
  const swaggerHabilitado = nodeEnv !== 'production' || config.get<string>('ENABLE_SWAGGER') === 'true';

  if (swaggerHabilitado) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('AQI AssesFlow API')
      .setDescription('API de gestión de activos, asignaciones e inventario de diademas')
      .setVersion('1')
      .addCookieAuth('aqi_access_token')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  if (nodeEnv === 'production' && config.get<string>('COOKIE_SECURE') === 'false') {
    logger.warn(
      'COOKIE_SECURE=false en producción: las cookies de sesión viajan sin la marca Secure. ' +
        'Úsalo solo si el tráfico no sale de una red interna de confianza; con HTTPS ponlo en true.',
    );
  }

  await app.listen(puerto);
  logger.log(`🚀 AQI AssesFlow corriendo en http://localhost:${puerto}/api/v1`);
  if (swaggerHabilitado) {
    logger.log(`📖 Swagger UI disponible en http://localhost:${puerto}/api/docs`);
  }
}
bootstrap();
