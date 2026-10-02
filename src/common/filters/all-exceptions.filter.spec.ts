import { ArgumentsHost, BadRequestException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

function crearHost(request: any) {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const response = { status };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  it('mantiene el shape estándar (statusCode/path/timestamp/message) para un mensaje simple', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = crearHost({ url: '/api/v1/x', method: 'POST' });

    filter.catch(new BadRequestException('Algo salió mal'), host);

    expect(status).toHaveBeenCalledWith(400);
    const body = json.mock.calls[0][0];
    expect(body).toMatchObject({ statusCode: 400, path: '/api/v1/x', message: 'Algo salió mal' });
    expect(body).not.toHaveProperty('errores');
  });

  it('preserva campos extra del objeto de respuesta (ej. "errores" de la carga masiva de Excel)', () => {
    const filter = new AllExceptionsFilter();
    const { host, json } = crearHost({ url: '/api/v1/diademas/importar', method: 'POST' });

    filter.catch(
      new BadRequestException({
        statusCode: 400,
        message: 'El archivo tiene 1 error(es). No se cargó ningún registro.',
        errores: [{ fila: 2, columna: 'numero_activo', mensaje: 'Campo obligatorio vacío.' }],
      }),
      host,
    );

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: 'El archivo tiene 1 error(es). No se cargó ningún registro.',
        errores: [{ fila: 2, columna: 'numero_activo', mensaje: 'Campo obligatorio vacío.' }],
      }),
    );
  });

  it('mantiene el array de mensajes de class-validator (ValidationPipe) como "message"', () => {
    const filter = new AllExceptionsFilter();
    const { host, json } = crearHost({ url: '/api/v1/x', method: 'POST' });

    filter.catch(
      new BadRequestException({
        statusCode: 400,
        message: ['campo x es requerido', 'campo y inválido'],
        error: 'Bad Request',
      }),
      host,
    );

    const body = json.mock.calls[0][0];
    expect(body.message).toEqual(['campo x es requerido', 'campo y inválido']);
    expect(body).not.toHaveProperty('error'); // "error" nunca se propaga, para no cambiar el contrato ya documentado
  });

  it('no filtra detalle interno para errores no controlados (500 genérico)', () => {
    const filter = new AllExceptionsFilter();
    const { host, json } = crearHost({ url: '/api/v1/x', method: 'GET' });

    filter.catch(new Error('boom interno con detalle sensible de Prisma/SQL'), host);

    expect(json).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 500, message: 'Error interno del servidor' }));
  });

  it('reconoce un PayloadTooLargeError de body-parser (413, no 500) y da un mensaje claro', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = crearHost({ url: '/api/v1/actas-generador/generar', method: 'POST' });

    const payloadTooLarge = Object.assign(new Error('request entity too large'), {
      status: 413,
      type: 'entity.too.large',
    });
    filter.catch(payloadTooLarge, host);

    expect(status).toHaveBeenCalledWith(413);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 413, message: 'El cuerpo de la solicitud es demasiado grande.' }),
    );
  });

  it('reconoce otros errores 4xx de body-parser (ej. JSON malformado) por "statusCode" en vez de "status"', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = crearHost({ url: '/api/v1/x', method: 'POST' });

    const jsonMalformado = Object.assign(new Error('Unexpected token'), { statusCode: 400, type: 'entity.parse.failed' });
    filter.catch(jsonMalformado, host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json.mock.calls[0][0].message).toContain('JSON inválido');
  });
});
