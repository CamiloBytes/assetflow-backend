import { MENSAJE_ERROR_INTERNO_GENERICO, saneaMensajeErrorInterno } from './sanea-mensaje-error.util';

describe('saneaMensajeErrorInterno', () => {
  describe('mensajes de terceros que filtran detalle interno', () => {
    it.each([
      ["ENOENT: no such file or directory, open '/srv/aqi-assesflow/storage/actas/2026/03/acta.pdf'"],
      ["EACCES: permission denied, scandir '/var/lib/aqi/storage'"],
      ['Error: la plantilla no se encontro en /opt/app/dist/templates/diademas/acta-f44.xlsx'],
      ['Invalid `prisma.actaDocumento.create()` invocation: FieldRaw query failed'],
      ['column "numero_activo" does not exist in relation "Activo"'],
      ['Error: something\n    at Object.<anonymous> (/app/dist/src/main.js:12:3)'],
      ['Cannot find module /app/node_modules/pdfmake/build/vfs_fonts.js'],
      ['unexpected token in /home/jose/aqi-assesflow-backend/src/main.ts'],
    ])('sustituye por el mensaje genérico: %s', (mensaje) => {
      expect(saneaMensajeErrorInterno(mensaje)).toBe(MENSAJE_ERROR_INTERNO_GENERICO);
    });

    it('sustituye rutas de Windows', () => {
      expect(saneaMensajeErrorInterno('Error al leer D:\\AQI-AssesFlow\\storage\\firmas\\a.png')).toBe(
        MENSAJE_ERROR_INTERNO_GENERICO,
      );
    });
  });

  describe('mensajes escritos por el backend', () => {
    it.each([
      'El archivo de firma no tiene un formato PNG válido.',
      'La consecución del acta no pudo generarse.',
      'El Excel no contiene una hoja llamada "Asignaciones"',
    ])('se conservan tal cual: %s', (mensaje) => {
      expect(saneaMensajeErrorInterno(mensaje)).toBe(mensaje);
    });
  });

  it('trunca los mensajes conservados que son demasiado largos', () => {
    const largo = 'a'.repeat(400);
    const resultado = saneaMensajeErrorInterno(largo);
    expect(resultado).toHaveLength(303);
    expect(resultado.endsWith('...')).toBe(true);
  });

  it.each([[undefined], [null], [''], ['   '], [42]])(
    'devuelve el mensaje genérico para una entrada no textual: %s',
    (entrada) => {
      expect(saneaMensajeErrorInterno(entrada)).toBe(MENSAJE_ERROR_INTERNO_GENERICO);
    },
  );

  it.each([
    ["Can't reach database server at `192.168.250.147:5432`"],
    ['connect ECONNREFUSED 10.0.0.5:5432'],
    ['getaddrinfo ENOTFOUND db.interna.local:5432'],
    ['Authentication failed against database server at db.interna.local'],
  ])('no deja pasar el host de la base de datos: %s', (mensaje) => {
    expect(saneaMensajeErrorInterno(mensaje)).toBe(MENSAJE_ERROR_INTERNO_GENERICO);
  });

  it('conserva mensajes de negocio con horas o filas', () => {
    expect(saneaMensajeErrorInterno('Fila 12: la hora 10:30 no es válida')).toBe('Fila 12: la hora 10:30 no es válida');
  });
});
