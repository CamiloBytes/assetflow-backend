import * as zlib from 'zlib';

/**
 * Cotas del decodificador de PNG.
 *
 * FirmaService ya limita la imagen *comprimida* a 3MB, pero el png es un formato comprimido: un
 * archivo de unos pocos KB puede declarar en IHDR unos cientos de miles de píxeles por lado y
 * forzar una asignación de ancho x alto x 4 bytes, además de la descompresión. Como el decode es
 * síncrono (`zlib.inflateSync`) y corre en el event loop, un PNG de 40KB con IHDR 30000x30000
 * basta para dejar el proceso sin memoria. Los límites son holgados para un canvas de firma real
 * (típicamente 800x400, hasta 4K con pantallas retina) y están muy por debajo del espacio de
 * direcciones.
 */
const ANCHO_MAXIMO = 4096;
const ALTO_MAXIMO = 4096;
const PIXELES_MAXIMOS = 4_000_000; // 16MB con RGBA de 8 bits
const BYTES_PNG_MAXIMOS = 8 * 1024 * 1024;
const BYTES_IDAT_MAXIMOS = 4 * 1024 * 1024;

const TABLA_CRC32 = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c;
  }
  return tabla;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = TABLA_CRC32[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function construirChunkPng(tipo: string, datos: Buffer): Buffer {
  const longitud = Buffer.alloc(4);
  longitud.writeUInt32BE(datos.length, 0);
  const tipoYDatos = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tipoYDatos), 0);
  return Buffer.concat([longitud, tipoYDatos, crc]);
}

function leerChunksPng(buffer: Buffer): { tipo: string; datos: Buffer }[] {
  const chunks: { tipo: string; datos: Buffer }[] = [];
  let offset = 8; // salta la firma PNG (8 bytes)
  while (offset + 8 <= buffer.length) {
    const longitud = buffer.readUInt32BE(offset);
    const tipo = buffer.toString('ascii', offset + 4, offset + 8);
    // Un chunk que declara más bytes de los que quedan en el buffer no se trunca en silencio:
    // se abandona el recorrido para no construir un PNG de走私 con datos incompletos.
    if (offset + 12 + longitud > buffer.length) break;
    const datos = buffer.subarray(offset + 8, offset + 8 + longitud);
    chunks.push({ tipo, datos });
    offset += 8 + longitud + 4; // longitud + tipo(4) + datos + crc(4)
  }
  return chunks;
}

function predictorPaeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Deshace el filtrado por scanline de PNG (spec §6: None/Sub/Up/Average/Paeth) y devuelve los
 * píxeles crudos, fila por fila, sin el byte de filtro al inicio de cada una. */
function desfiltrarScanlinesPng(datosSinComprimir: Buffer, width: number, height: number, bpp: number): Buffer {
  const stride = width * bpp;
  const salida = Buffer.alloc(stride * height);
  let offsetEntrada = 0;
  for (let y = 0; y < height; y++) {
    const filtro = datosSinComprimir[offsetEntrada];
    offsetEntrada += 1;
    const filaActual = salida.subarray(y * stride, (y + 1) * stride);
    const filaAnterior = y > 0 ? salida.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const crudo = datosSinComprimir[offsetEntrada + x];
      const a = x >= bpp ? filaActual[x - bpp] : 0;
      const b = filaAnterior ? filaAnterior[x] : 0;
      const c = filaAnterior && x >= bpp ? filaAnterior[x - bpp] : 0;
      let valor: number;
      switch (filtro) {
        case 0:
          valor = crudo;
          break;
        case 1:
          valor = crudo + a;
          break;
        case 2:
          valor = crudo + b;
          break;
        case 3:
          valor = crudo + Math.floor((a + b) / 2);
          break;
        case 4:
          valor = crudo + predictorPaeth(a, b, c);
          break;
        default:
          valor = crudo;
      }
      filaActual[x] = valor & 0xff;
    }
    offsetEntrada += stride;
  }
  return salida;
}

/** Marca como "tinta" cada píxel con alpha por encima de un umbral mínimo, y le suma un halo de
 * `radio` píxeles alrededor (dilatación morfológica simple) — un trazo de firma capturado suele
 * quedar muy delgado (1-2px) una vez escalado dentro de su recuadro, y esto lo engruesa un poco
 * para que se lea mejor sin volverse una mancha. */
function dilatarMascaraDeTinta(pixeles: Buffer, width: number, height: number, bpp: number, umbralAlpha: number, radio: number): Uint8Array {
  const total = width * height;
  const original = new Uint8Array(total);
  for (let p = 0; p < total; p++) original[p] = pixeles[p * bpp + 3] > umbralAlpha ? 1 : 0;

  const dilatada = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let marcado = 0;
      for (let dy = -radio; dy <= radio && !marcado; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -radio; dx <= radio; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          if (original[ny * width + nx]) {
            marcado = 1;
            break;
          }
        }
      }
      dilatada[y * width + x] = marcado;
    }
  }
  return dilatada;
}

/**
 * Si la imagen no tiene transparencia (todos los píxeles opacos), reemplaza el alpha por la tinta
 * deducida de la luminosidad: oscuro = tinta (alpha 255), claro = fondo (alpha 0). Usa percentiles
 * (1 % oscuro, 90 % claro) para tolerar fotos con fondo grisáceo; si casi no hay contraste, no hay
 * trazo que distinguir y se deja la imagen sin tocar. Con transparencia real no hace nada.
 */
function convertirOpacaEnTransparenciaDeTinta(pixeles: Buffer, total: number, bpp: number): void {
  for (let p = 0; p < total; p++) if (pixeles[p * bpp + 3] < 250) return;

  const hist = new Uint32Array(256);
  const lum = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    const i = p * bpp;
    const l = Math.round(0.299 * pixeles[i] + 0.587 * pixeles[i + 1] + 0.114 * pixeles[i + 2]);
    lum[p] = l;
    hist[l]++;
  }
  const percentil = (fraccion: number): number => {
    let acumulado = 0;
    for (let v = 0; v < 256; v++) {
      acumulado += hist[v];
      if (acumulado >= total * fraccion) return v;
    }
    return 255;
  };
  const tinta = percentil(0.01);
  const fondo = percentil(0.9);
  if (fondo - tinta < 40) return;

  const corte = tinta + 0.55 * (fondo - tinta);
  for (let p = 0; p < total; p++) pixeles[p * bpp + 3] = lum[p] <= corte ? 255 : 0;
}

/**
 * Vuelve totalmente opaco y negro cualquier píxel con algo de tinta (alpha por encima de un
 * umbral mínimo, con el trazo ligeramente engrosado — ver dilatarMascaraDeTinta) de una firma
 * PNG. Un canvas de firma (`canvas.toDataURL('image/png')`, como el que usa cualquier
 * signature-pad) suele exportar el trazo semitransparente/antialiaseado y muy delgado, lo que al
 * componerse sobre el fondo blanco de la celda y escalarse dentro de un recuadro pequeño se ve
 * "pálido" y difícil de leer en vez de un trazo negro sólido y legible.
 * Solo se procesa el caso estándar que produce un canvas (RGBA de 8 bits, sin entrelazar ni
 * paleta); cualquier otro formato de PNG se deja intacto — mejor una firma pálida que arriesgarse
 * a corromper la imagen con un decodificador incompleto.
 */
function oscurecerFirmaPng(buffer: Buffer): Buffer {
  try {
    if (buffer.length > BYTES_PNG_MAXIMOS) return buffer;

    const chunks = leerChunksPng(buffer);
    const ihdr = chunks.find((c) => c.tipo === 'IHDR');
    if (!ihdr || ihdr.datos.length < 13) return buffer;

    const width = ihdr.datos.readUInt32BE(0);
    const height = ihdr.datos.readUInt32BE(4);
    const bitDepth = ihdr.datos[8];
    const colorType = ihdr.datos[9];
    const metodoInterlace = ihdr.datos[12];
    if (bitDepth !== 8 || colorType !== 6 || metodoInterlace !== 0) return buffer; // no es RGBA-8 sin entrelazar

    // Las dimensiones se validan ANTES de cualquier asignación: width y height son enteros de 32
    // bits controlados por el archivo, y desfiltrarScanlinesPng reserva width*height*4 bytes.
    if (width === 0 || height === 0) return buffer;
    if (width > ANCHO_MAXIMO || height > ALTO_MAXIMO) return buffer;
    if (width * height > PIXELES_MAXIMOS) return buffer;

    const idat = Buffer.concat(chunks.filter((c) => c.tipo === 'IDAT').map((c) => c.datos));
    if (idat.length > BYTES_IDAT_MAXIMOS) return buffer;

    const bpp = 4; // RGBA de 8 bits
    const stride = width * bpp;
    // Tamaño exacto que debe tener el stream descomprimido: un byte de filtro por fila más la
    // fila completa. maxOutputLength convierte una bomba de descompresión en un throw controlado.
    const bytesDescomprimidos = (stride + 1) * height;
    const sinComprimir = zlib.inflateSync(idat, { maxOutputLength: bytesDescomprimidos });
    // Un PNG válido descomprime exactamente a width*(bpp+1)*height bytes. Si no cuadra, el archivo
    // está truncado o es hostil: se devuelve la firma original en vez de reempaquetar píxeles de
    // relleno, que es lo que produciría desfiltrar una entrada corta.
    if (sinComprimir.length !== bytesDescomprimidos) return buffer;
    const pixeles = desfiltrarScanlinesPng(sinComprimir, width, height, bpp);

    // Una imagen subida (foto/escaneo, o aplanada sobre blanco por el front) llega 100% opaca: tratar
    // el alpha como tinta pintaba TODO el recuadro de negro. En ese caso la tinta sale de la luminosidad.
    convertirOpacaEnTransparenciaDeTinta(pixeles, width * height, bpp);

    const UMBRAL_ALPHA = 8; // por debajo de esto se considera "sin tinta" (ruido/antialiasing residual)
    const mascara = dilatarMascaraDeTinta(pixeles, width, height, bpp, UMBRAL_ALPHA, 1);
    for (let p = 0; p < mascara.length; p++) {
      const i = p * bpp;
      if (mascara[p]) {
        pixeles[i] = 0;
        pixeles[i + 1] = 0;
        pixeles[i + 2] = 0;
        pixeles[i + 3] = 255;
      } else {
        pixeles[i + 3] = 0;
      }
    }

    const reFiltrado = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
      reFiltrado[y * (stride + 1)] = 0; // filtro "None" en toda la imagen (simple y correcto)
      pixeles.copy(reFiltrado, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }
    const idatNuevo = zlib.deflateSync(reFiltrado);

    return Buffer.concat([
      buffer.subarray(0, 8), // firma PNG original
      construirChunkPng('IHDR', ihdr.datos),
      construirChunkPng('IDAT', idatNuevo),
      construirChunkPng('IEND', Buffer.alloc(0)),
    ]);
  } catch {
    return buffer; // cualquier PNG con una estructura no prevista: se usa la firma original
  }
}

/**
 * Prepara una firma (ya decodificada por FirmaService) para insertarla en el PDF: si es PNG, la
 * oscurece/engruesa (ver oscurecerFirmaPng — un canvas de firma suele salir pálido y muy
 * delgado); un JPEG se deja tal cual, nunca trae transparencia que oscurecer. Devuelve un data
 * URL listo para registrar en `TDocumentDefinitions.images` de pdfmake.
 */
export function prepararFirmaComoDataUrl(buffer: Buffer, extension: 'png' | 'jpg'): string {
  const bufferFinal = extension === 'png' ? oscurecerFirmaPng(buffer) : buffer;
  const mime = extension === 'jpg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${bufferFinal.toString('base64')}`;
}
