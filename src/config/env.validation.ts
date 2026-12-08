import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsIP,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  IsNotIn,
  ValidateIf,
  validateSync,
} from 'class-validator';

enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

class EnvironmentVariables {
  @IsEnum(Environment)
  NODE_ENV: Environment;

  @IsNumber()
  PORT: number;

  @IsIP()
  BACKEND_BIND_HOST: string = '127.0.0.1';

  @IsString()
  DATABASE_URL: string;

  @IsString()
  @MinLength(32, { message: 'JWT_ACCESS_SECRET debe tener al menos 32 caracteres' })
  JWT_ACCESS_SECRET: string;

  @IsString()
  @MinLength(32, { message: 'JWT_REFRESH_SECRET debe tener al menos 32 caracteres' })
  JWT_REFRESH_SECRET: string;

  @IsString()
  JWT_ACCESS_EXPIRES_IN: string;

  @IsString()
  JWT_REFRESH_EXPIRES_IN: string;

  @IsString()
  CORS_ORIGIN: string;

  // Orígenes HTTP/WebSocket a los que los clientes pueden abrir conexiones (incluido Socket.IO).
  // Se normalizan y validan al arrancar en main.ts; no se permite incluir rutas ni query strings.
  @IsOptional()
  @IsString()
  CSP_CONNECT_SRC?: string;

  @IsOptional()
  @IsString()
  RRHH_SQL_SERVER?: string;

  @IsOptional()
  @IsNumber()
  RRHH_SQL_PORT?: number;

  @IsOptional()
  @IsString()
  RRHH_SQL_DATABASE?: string;

  @IsOptional()
  @IsString()
  RRHH_SQL_USER?: string;

  @IsOptional()
  @IsString()
  RRHH_SQL_PASSWORD?: string;

  // Tabla o vista de empleados ("esquema.objeto", con o sin corchetes). Solo letras, dígitos y _.
  @IsOptional()
  @Matches(/^(\[?[A-Za-z0-9_]+\]?\.){0,2}\[?[A-Za-z0-9_]+\]?$/, { message: 'RRHH_SQL_OBJETO debe ser un nombre "esquema.objeto" sin caracteres especiales' })
  RRHH_SQL_OBJETO?: string;

  // Raíz de almacenamiento persistente de actas y firmas (dentro se crean actas/ y firmas/).
  // OBLIGATORIA en producción: debe apuntar a un directorio FUERA del directorio de despliegue
  // (ej. /var/lib/aqi-assesflow/storage o D:\AQI-AssesFlow\storage), para que actualizar la
  // aplicación no borre los documentos. En desarrollo, si se omite, se usa "<cwd>/storage".
  @ValidateIf((o: EnvironmentVariables) => o.NODE_ENV === Environment.Production)
  @IsString({
    message:
      'ACTAS_STORAGE_PATH es obligatoria cuando NODE_ENV=production. Debe apuntar a un directorio persistente fuera del directorio de la aplicación (ver DEPLOYMENT.md).',
  })
  @MinLength(1)
  ACTAS_STORAGE_PATH?: string;


  @IsOptional()
  @IsString()
  ACTAS_TEMP_PATH?: string;


  @IsOptional()
  @IsString()
  @MinLength(1)
  IMPORTES_XLSX_PATH?: string;

  @IsOptional()
  @IsString()
  MICROSOFT_TENANT_ID?: string;

  @IsOptional()
  @IsString()
  MICROSOFT_CLIENT_ID?: string;

  @IsOptional()
  @IsString()
  MICROSOFT_CLIENT_SECRET?: string;

  @IsOptional()
  @IsString()
  MAIL_FROM?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(?:\d+|[a-zA-Z0-9_.\-/,\s]+)$/, {
    message:
      'TRUST_PROXY debe ser un número de saltos o una lista de CIDR/nombres separados por coma (ej. "loopback, 10.0.0.0/8")',
  })
  @IsNotIn(['true', 'false', 'all'], {
    message: 'TRUST_PROXY no puede ser "true": confía en cabeceras X-Forwarded-For que el cliente controla',
  })
  TRUST_PROXY?: string;


  @IsOptional()
  @IsString()
  @IsIn(['true', 'false'], { message: 'ENABLE_SWAGGER solo admite "true" o "false"' })
  ENABLE_SWAGGER?: string;

  // En producción las cookies son Secure por defecto. Solo debe desactivarse si el servicio
  // se expone temporalmente por HTTP dentro de una red confiable; HTTPS es la configuración
  // recomendada para cualquier acceso real.
  @IsOptional()
  @IsString()
  @IsIn(['true', 'false'], { message: 'COOKIE_SECURE solo admite "true" o "false"' })
  COOKIE_SECURE?: string;

  // Rechaza (403) toda petición HTTP que no llegue cifrada. Por defecto activo en producción.
  @IsOptional()
  @IsString()
  @IsIn(['true', 'false'], { message: 'REQUIRE_HTTPS solo admite "true" o "false"' })
  REQUIRE_HTTPS?: string;
}

// Se ejecuta al arrancar la app: si falta o está mal una variable, Nest no levanta el servidor.
export function validate(config: Record<string, unknown>) {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validatedConfig, { skipMissingProperties: false });

  if (errors.length > 0) {
    throw new Error(
      `Variables de entorno inválidas:\n${errors
        .map((e) => Object.values(e.constraints ?? {}).join(', '))
        .join('\n')}`,
    );
  }
  if (validatedConfig.NODE_ENV === Environment.Production || validatedConfig.REQUIRE_HTTPS === 'true') {
    if (validatedConfig.REQUIRE_HTTPS === 'false') throw new Error('REQUIRE_HTTPS=false no está permitido en producción.');
    if (validatedConfig.COOKIE_SECURE === 'false') throw new Error('COOKIE_SECURE=false no está permitido en producción.');
    // Un número de saltos no identifica al proxy: cualquier cliente directo podría falsificar HTTPS.
    if (validatedConfig.TRUST_PROXY && /^\d+$/.test(validatedConfig.TRUST_PROXY.trim())) throw new Error('En producción TRUST_PROXY debe identificar IPs/CIDR de proxies confiables, por ejemplo loopback; no un número de saltos.');
    const origenes = validatedConfig.CORS_ORIGIN.split(',').map(o => o.trim()).filter(Boolean);
    if (!origenes.length) throw new Error('CORS_ORIGIN requiere al menos un origen HTTPS en producción.');
    for (const valor of origenes) {
      let seguro = false;
      try {
        const origen = new URL(valor);
        seguro = origen.protocol === 'https:' && !origen.username && !origen.password && origen.pathname === '/' && !origen.search && !origen.hash;
      } catch { /* Fallar sin imprimir valores de configuración. */ }
      if (!seguro) throw new Error('CORS_ORIGIN solo admite orígenes HTTPS válidos en producción.');
    }
  }
  return validatedConfig;
}
