export interface FuenteEmpleadoSqlServer {
  'Nombre Completo': string | null;
  Identificacion: string;
  TipoDocumento: string | null;
  FechaIngreso: Date | null;
  FechaRetiro: Date | null;
  Estado: string;
  Area: string;
  'Centro Costo': string;
  'Linea Servicio': string;
  /** Cliente = campaña. */
  Cliente: string | null;
}
