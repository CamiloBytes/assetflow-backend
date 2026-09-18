import { plainToInstance } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, MinLength, ValidateIf, validateSync } from 'class-validator';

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

  // Ruta única y centralizada del cubo de empleados (RRHH); opcional porque hoy se usa una
  // copia local y todavía no hay un cubo "oficial" conectado en todos los entornos.
  @IsOptional()
  @IsString()
  CUBO_EMPLEADOS_PATH?: string;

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

  // Carpeta de trabajo temporal del generador de actas. Opcional: por defecto
  // <ACTAS_STORAGE_PATH>/.tmp. Se limpia después de cada generación; excluir de los backups.
  @IsOptional()
  @IsString()
  ACTAS_TEMP_PATH?: string;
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
  return validatedConfig;
}
