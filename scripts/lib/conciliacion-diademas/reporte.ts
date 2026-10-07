/**
 * Generación del reporte de conciliación (modo dry-run y como registro de auditoría de la carga
 * real): resumen por consola (punto 19 del requerimiento) + CSVs detallados (punto 20).
 */
import * as fs from 'fs';
import * as path from 'path';
import { normalizarSede } from './normalizadores';
import { ResumenHoja, ResultadoLectura } from './lector-excel';
import { AnomaliaDetectada, DuplicadoDetectado, FilaOmitida, ParConciliado, ResultadoConciliacion, RetornoOrfano } from './tipos';

function csvEscape(valor: unknown): string {
  const texto = valor === null || valor === undefined ? '' : String(valor);
  if (/[",\n]/.test(texto)) return `"${texto.replace(/"/g, '""')}"`;
  return texto;
}

function escribirCsv(rutaSalida: string, columnas: string[], filas: unknown[][]): void {
  const lineas = [columnas.map(csvEscape).join(','), ...filas.map((f) => f.map(csvEscape).join(','))];
  fs.writeFileSync(rutaSalida, lineas.join('\n') + '\n', 'utf-8');
}

function fechaIso(fecha: Date | null | undefined): string {
  return fecha ? fecha.toISOString().slice(0, 10) : '';
}

/**
 * Punto 11 del requerimiento (y hallazgo del análisis real: 221 placas y 65 cédulas aparecen en
 * AMBOS archivos de sede) — como Activo.numeroActivo es único globalmente en el schema, esto es
 * una decisión de negocio (¿son unidades físicas distintas que coincidieron de numeración por
 * casualidad, o la misma unidad transferida entre sedes?) que no se puede adivinar. Se reporta
 * aparte para que un humano lo revise antes de la carga real.
 */
function detectarSolapamientoEntreSedes(pares: ParConciliado[]): { placas: string[]; cedulas: string[] } {
  const sedesPorPlaca = new Map<string, Set<string>>();
  const sedesPorCedula = new Map<string, Set<string>>();

  for (const par of pares) {
    const sede = normalizarSede(par.asignacion.sede);
    if (par.asignacion.placa) {
      const set = sedesPorPlaca.get(par.asignacion.placa) ?? new Set();
      set.add(sede);
      sedesPorPlaca.set(par.asignacion.placa, set);
    }
    const setCedula = sedesPorCedula.get(par.cedula) ?? new Set();
    setCedula.add(sede);
    sedesPorCedula.set(par.cedula, setCedula);
  }

  return {
    placas: [...sedesPorPlaca.entries()].filter(([, sedes]) => sedes.size > 1).map(([placa]) => placa),
    cedulas: [...sedesPorCedula.entries()].filter(([, sedes]) => sedes.size > 1).map(([cedula]) => cedula),
  };
}

export function imprimirResumenConsola(lectura: ResultadoLectura, resultado: ResultadoConciliacion): void {
  console.log('\n===== HOJAS PROCESADAS =====');
  for (const h of lectura.hojas) {
    if (h.tipo === 'IGNORADA') {
      console.log(`  [IGNORADA] ${h.archivo} / ${h.hoja} — ${h.motivo}`);
    } else {
      console.log(`  [${h.tipo}] ${h.archivo} / ${h.hoja} — ${h.filasLeidas} filas válidas`);
    }
  }

  console.log('\n===== RESUMEN DE CONCILIACIÓN =====');
  console.log(`Asignaciones leídas:        ${resultado.resumen.totalAsignaciones}`);
  console.log(`Retornos leídos:            ${resultado.resumen.totalRetornos}`);
  console.log(`Filas omitidas (datos incompletos): ${lectura.omitidas.length}`);
  console.log('Conciliadas por resultado:');
  for (const [resultadoTipo, cantidad] of Object.entries(resultado.resumen.conciliados).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${resultadoTipo.padEnd(28)} ${cantidad}`);
  }
  console.log(`Devoluciones huérfanas (sin asignación clara): ${resultado.resumen.retornosOrfanos}`);
  console.log(`Duplicados en ASIGNACION:   ${resultado.resumen.duplicadosAsignacion}`);
  console.log(`Duplicados en RETORNO:      ${resultado.resumen.duplicadosRetorno}`);
  console.log(`Anomalías detectadas:       ${resultado.resumen.anomalias}`);

  const solapamiento = detectarSolapamientoEntreSedes(resultado.pares);
  if (solapamiento.placas.length || solapamiento.cedulas.length) {
    console.log('\n⚠ SOLAPAMIENTO ENTRE SEDES (decisión de negocio pendiente, ver reporte detallado):');
    console.log(`  ${solapamiento.placas.length} placas y ${solapamiento.cedulas.length} cédulas aparecen bajo más de una sede.`);
    console.log('  No se puede determinar solo con los datos si son coincidencias de numeración entre inventarios');
    console.log('  independientes de cada sede, o transferencias reales de la misma unidad — revisar antes de la carga real.');
  }

  const omitidasPorMotivo = new Map<string, number>();
  for (const o of lectura.omitidas) omitidasPorMotivo.set(o.motivo, (omitidasPorMotivo.get(o.motivo) ?? 0) + 1);
  if (omitidasPorMotivo.size) {
    console.log('\nOmitidas por motivo:');
    for (const [motivo, cantidad] of omitidasPorMotivo) console.log(`  ${motivo.padEnd(20)} ${cantidad}`);
  }
  console.log('=====================================\n');
}

export interface RutasReporte {
  detalle: string;
  huerfanos: string;
  duplicados: string;
  anomalias: string;
  omitidas: string;
  hojas: string;
}

export function escribirReporteDetallado(
  directorioSalida: string,
  lectura: ResultadoLectura,
  resultado: ResultadoConciliacion,
  timestamp = new Date().toISOString().replace(/[:.]/g, '-'),
): RutasReporte {
  fs.mkdirSync(directorioSalida, { recursive: true });

  const rutas: RutasReporte = {
    detalle: path.join(directorioSalida, `conciliacion-${timestamp}.csv`),
    huerfanos: path.join(directorioSalida, `retornos-orfanos-${timestamp}.csv`),
    duplicados: path.join(directorioSalida, `duplicados-${timestamp}.csv`),
    anomalias: path.join(directorioSalida, `anomalias-${timestamp}.csv`),
    omitidas: path.join(directorioSalida, `omitidas-${timestamp}.csv`),
    hojas: path.join(directorioSalida, `hojas-procesadas-${timestamp}.csv`),
  };

  escribirCsv(
    rutas.detalle,
    [
      'cedula', 'nombre', 'placa_asignada', 'fecha_asignacion', 'placa_devuelta', 'fecha_devolucion',
      'resultado', 'motivo', 'placa_coincide', 'es_reemplazo_administrativo', 'requiere_baja', 'requiere_descuento',
      'archivo_origen_asignacion', 'hoja_origen_asignacion', 'fila_excel_asignacion',
      'archivo_origen_devolucion', 'hoja_origen_devolucion', 'fila_excel_devolucion',
    ],
    pareConFilas(resultado.pares),
  );

  escribirCsv(
    rutas.huerfanos,
    ['cedula', 'nombre', 'placa_devuelta', 'fecha_devolucion', 'motivo', 'archivo_origen', 'hoja_origen', 'fila_excel'],
    huerfanoConFilas(resultado.retornosOrfanos),
  );

  escribirCsv(
    rutas.duplicados,
    ['entidad', 'tipo', 'cedula', 'placa', 'fecha', 'motivo', 'cantidad_filas', 'archivos_origen'],
    duplicadoConFilas(resultado.duplicadosAsignacion.concat(resultado.duplicadosRetorno)),
  );

  escribirCsv(
    rutas.anomalias,
    ['tipo', 'motivo', 'detalle'],
    anomaliaConFilas(resultado.anomalias),
  );

  escribirCsv(
    rutas.omitidas,
    ['tipo', 'motivo', 'archivo_origen', 'hoja_origen', 'fila_excel', 'detalle'],
    omitidaConFilas(lectura.omitidas),
  );

  escribirCsv(
    rutas.hojas,
    ['archivo', 'hoja', 'tipo', 'filas_leidas', 'motivo'],
    hojaConFilas(lectura.hojas),
  );

  return rutas;
}

function pareConFilas(pares: ParConciliado[]): unknown[][] {
  return pares.map((p) => [
    p.cedula,
    p.nombre,
    p.asignacion.placaOriginal,
    fechaIso(p.asignacion.fecha),
    p.retorno?.placaOriginal ?? '',
    fechaIso(p.retorno?.fecha),
    p.resultado,
    p.motivo,
    p.placaCoincide === null ? '' : p.placaCoincide,
    p.esReemplazoAdministrativo,
    p.requiereBaja,
    p.requiereDescuento,
    p.asignacion.archivoOrigen,
    p.asignacion.hojaOrigen,
    p.asignacion.filaExcel,
    p.retorno?.archivoOrigen ?? '',
    p.retorno?.hojaOrigen ?? '',
    p.retorno?.filaExcel ?? '',
  ]);
}

function huerfanoConFilas(orfanos: RetornoOrfano[]): unknown[][] {
  return orfanos.map((o) => [
    o.retorno.cedulaOriginal,
    o.retorno.nombre,
    o.retorno.placaOriginal,
    fechaIso(o.retorno.fecha),
    o.motivo,
    o.retorno.archivoOrigen,
    o.retorno.hojaOrigen,
    o.retorno.filaExcel,
  ]);
}

function duplicadoConFilas(duplicados: DuplicadoDetectado[]): unknown[][] {
  return duplicados.map((d) => [
    d.entidad,
    d.tipo,
    d.filas[0].cedulaOriginal,
    d.filas[0].placaOriginal,
    fechaIso(d.filas[0].fecha),
    d.motivo,
    d.filas.length,
    [...new Set(d.filas.map((f) => `${f.archivoOrigen}/${f.hojaOrigen}#${f.filaExcel}`))].join(' | '),
  ]);
}

function anomaliaConFilas(anomalias: AnomaliaDetectada[]): unknown[][] {
  return anomalias.map((a) => [a.tipo, a.motivo, JSON.stringify(a.detalle)]);
}

function omitidaConFilas(omitidas: FilaOmitida[]): unknown[][] {
  return omitidas.map((o) => [o.tipo, o.motivo, o.archivoOrigen, o.hojaOrigen, o.filaExcel, o.detalle]);
}

function hojaConFilas(hojas: ResumenHoja[]): unknown[][] {
  return hojas.map((h) => [h.archivo, h.hoja, h.tipo, h.filasLeidas, h.motivo ?? '']);
}
