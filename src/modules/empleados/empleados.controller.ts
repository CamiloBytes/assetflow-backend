import { Body, Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateEmpleadoDto } from './dto/create-empleado.dto';
import { SincronizarEmpleadosDto } from './dto/sincronizar-empleados.dto';
import { EmpleadosService } from './empleados.service';
import { ExcelEmpleadosService } from './integrations/excel-empleados.service';
import { RevisarDescuentosService } from './integrations/revisar-descuentos.service';

@Controller({ path: 'empleados', version: '1' })
export class EmpleadosController {
  constructor(
    private readonly empleadosService: EmpleadosService,
    private readonly excelEmpleadosService: ExcelEmpleadosService,
    private readonly revisarDescuentosService: RevisarDescuentosService,
  ) {}

  @Get()
  findAll() {
    return this.empleadosService.findAll();
  }

  // Alta manual, útil para pruebas mientras se define la conexión real al cubo de RRHH.
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  create(@Body() dto: CreateEmpleadoDto) {
    return this.empleadosService.create(dto);
  }

  // "Botón" de actualización del cubo: lee el Excel (solo lectura, nunca lo modifica),
  // valida sus columnas, compara y actualiza empleados, detecta retiros, y cruza los
  // retirados con sus diademas para proponer casos de posible descuento (sin crear
  // solicitudes automáticamente; eso lo decide un Administrador de Activos TI).
  // A futuro esto se puede disparar también por cron (@nestjs/schedule) contra el cubo real.
  @Roles(RolNombre.ADMIN_SISTEMA)
  @Post('sincronizar')
  async sincronizar(@Body() dto: SincronizarEmpleadosDto) {
    const sincronizacionCubo = await this.excelEmpleadosService.sincronizarDesdeArchivo(dto.filePath);
    const analisisDescuentos = await this.revisarDescuentosService.analizarCasosDescuento();
    return { sincronizacionCubo, analisisDescuentos };
  }

  // Re-corre solo el cruce empleados-retirados/diademas contra lo que ya hay en BD,
  // sin volver a leer el Excel (útil si cambiaste las palabras clave de clasificación).
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI)
  @Get('casos-descuento')
  casosDescuento() {
    return this.revisarDescuentosService.analizarCasosDescuento();
  }

  @Get('inactivos-con-activos')
  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  findInactivosConActivos() {
    return this.empleadosService.findInactivosConActivosPendientes();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.empleadosService.findOne(id);
  }
}