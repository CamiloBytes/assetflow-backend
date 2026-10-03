import { plainToInstance } from 'class-transformer';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Matches, MinLength, ValidateIf, validateSync } from 'class-validator';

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

  // Raíz obligatoria para el filePath que envían los clientes en los tres endpoints de
  // importación de Excel (/activos/carga-historica, /diademas/carga-historica y
  // /empleados/sincronizar). El filePath se resuelve contra esta raíz y se rechaza si sale de
  // ella, de modo que un administrador no pueda elegir qué archivo del disco lee el servidor.
  // Opcional: por defecto "<cwd>/uploads/importaciones".
  @IsOptional()
  @IsString()
  @MinLength(1)
  IMPORTES_XLSX_PATH?: string;

  // Capas de proxy confiables para que req.ip sea la IP real del cliente (rate limiting, bloqueo
  // de cuenta y auditoría). Opcional; si se omite no se configura trust proxy.
  // Debe ser un entero de saltos o una lista de CIDR/nombres: NUNCA "true", porque confiaría en
  // cabeceras X-Forwarded-For que puede falsificar el propio cliente.
  @IsOptional()
  @IsString()
  @Matches(/^\d+$|^[a-zA-Z0-9_,\s-]+$/, {
    message: 'TRUST_PROXY debe ser un número de saltos o una lista de CIDR/nombres, nunca "true"',
  })
  TRUST_PROXY?: string;

  // Interruptor explícito para servir Swagger en producción. Opcional; por defecto apagado.
  @IsOptional()
  @IsBoolean()
  ENABLE_SWAGGER?: boolean;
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
