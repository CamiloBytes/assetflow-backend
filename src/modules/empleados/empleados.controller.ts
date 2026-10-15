import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { LIMITE_DEFECTO } from '../../common/pagination/paginacion.util';
import { paginarListas } from '../../common/pagination/paginar-listas.util';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateEmpleadoDto } from './dto/create-empleado.dto';
import { EmployeeSearchDto } from './dto/employee-search.dto';
import { SincronizarEmpleadosDto } from './dto/sincronizar-empleados.dto';
import { EmpleadosService } from './empleados.service';
import { ExcelEmpleadosService } from './integrations/excel-empleados.service';
import { RevisarDescuentosService } from './integrations/revisar-descuentos.service';

@ApiTags('Empleados')
@Controller({ path: 'empleados', version: '1' })
export class EmpleadosController {
  constructor(
    private readonly empleadosService: EmpleadosService,
    private readonly excelEmpleadosService: ExcelEmpleadosService,
    private readonly revisarDescuentosService: RevisarDescuentosService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar todos los empleados' })
  findAll(@Query() q: PaginacionQueryDto) {
    return this.empleadosService.findAll(q);
  }

  // Debe ir ANTES de ":id" para evitar conflicto de ruta.
  @Get('buscar')
  @ApiOperation({ summary: 'Buscar empleados por nombre, identificación o cargo (paginado)' })
  @ApiResponse({ status: 200, description: 'Lista paginada de empleados que coinciden con la búsqueda' })
  buscar(@Query() dto: EmployeeSearchDto) {
    return this.empleadosService.buscar(dto);
  }

  // Alta manual, útil para pruebas mientras se define la conexión real al cubo de RRHH.
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('EMPLEADOS_CREAR')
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
  @Permiso('DESCUENTOS_VER_ANALISIS')
  @Get('casos-descuento')
  async casosDescuento(@Query() q: PaginacionQueryDto) {
    return paginarListas(await this.revisarDescuentosService.analizarCasosDescuento(), ['casosParaRevision'], q, LIMITE_DEFECTO);
  }

  @Get('inactivos-con-activos')
  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('EMPLEADOS_INACTIVOS_VER_DETALLE')
  findInactivosConActivos(@Query() q: PaginacionQueryDto) {
    return this.empleadosService.findInactivosConActivosPendientes(q);
  }

  @Get('temporales-pendientes')
  @Roles(RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('EMPLEADOS_TEMPORALES_VER')
  @ApiOperation({ summary: 'Listar asignaciones temporales con empleados detectados como contratados (pendientes de aprobación)' })
  findTemporalesPendientes(@Query() q: PaginacionQueryDto) {
    return this.empleadosService.findAsignacionesTemporalesPendientes(q);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.empleadosService.findOne(id);
  }
}