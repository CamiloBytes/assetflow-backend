import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // Errores de body-parser (ej. PayloadTooLargeError cuando el body excede el límite
    // configurado en main.ts, o JSON malformado) NO son HttpException de Nest — son Error
    // planos con `.status`/`.statusCode` (convención de Express/raw-body). Sin este chequeo,
    // caían todos en el 500 genérico de abajo, escondiendo al cliente que el problema real era
    // el tamaño del payload (o el JSON mal formado), no un error interno.
    const statusBodyParser = this.statusDeErrorBodyParser(exception);

    const status = exception instanceof HttpException ? exception.getStatus() : statusBodyParser ?? HttpStatus.INTERNAL_SERVER_ERROR;

    const responseBody = exception instanceof HttpException ? exception.getResponse() : null;

    // Un 5xx NUNCA debe devolver el mensaje crudo, ni siquiera cuando viene envuelto en una
    // HttpException: `new InternalServerErrorException(err.message)` es la forma más común de que
    // un error de fs o de Prisma termine exponiendo rutas absolutas del servidor o SQL. El detalle
    // real se queda en el log de más abajo.
    const esErrorServidor = status >= HttpStatus.INTERNAL_SERVER_ERROR;

    const message = esErrorServidor
      ? 'Error interno del servidor'
      : typeof responseBody === 'string'
        ? responseBody
        : responseBody && typeof responseBody === 'object'
          ? (responseBody as any).message ?? responseBody
          : statusBodyParser
            ? this.mensajeErrorBodyParser(statusBodyParser)
            : 'Error interno del servidor';

    // Algunas excepciones adjuntan campos propios además de "message" (ej. BadRequestException con
    // un array "errores" de { fila, columna, mensaje } en la carga masiva de Excel). Se preservan
    // tal cual llegan; el resto de las excepciones (string simple, o array de class-validator) no
    // tiene estos campos, así que el shape documentado en la sección 1.1 de API_FRONTEND.md
    // (statusCode/path/timestamp/message) no cambia para ellas.
    const camposExtra =
      !esErrorServidor && responseBody && typeof responseBody === 'object'
        ? Object.fromEntries(
            Object.entries(responseBody as Record<string, unknown>).filter(
              ([clave]) => !['statusCode', 'message', 'error'].includes(clave),
            ),
          )
        : {};

    // Loggeamos el detalle completo internamente, pero al cliente nunca le mandamos
    // stack traces ni detalles de Prisma/SQL (evita fuga de info de la BD).
    if (esErrorServidor) {
      this.logger.error(
        `${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(status).json({
      statusCode: status,
      path: request.url,
      timestamp: new Date().toISOString(),
      message,
      ...camposExtra,
    });
  }

  /** Devuelve el status HTTP (4xx) si `exception` es un error de body-parser, o `null` si no. */
  private statusDeErrorBodyParser(exception: unknown): number | null {
    if (!(exception instanceof Error) || exception instanceof HttpException) return null;
    const status = (exception as any).status ?? (exception as any).statusCode;
    return typeof status === 'number' && status >= 400 && status < 500 ? status : null;
  }

  private mensajeErrorBodyParser(status: number): string {
    if (status === HttpStatus.PAYLOAD_TOO_LARGE) {
      return 'El cuerpo de la solicitud es demasiado grande.';
    }
    return 'El cuerpo de la solicitud no se pudo procesar (JSON inválido o mal formado).';
  }
}
