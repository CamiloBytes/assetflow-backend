import { Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { LIMITE_DEFECTO } from '../../common/pagination/paginacion.util';
import { paginarListas } from '../../common/pagination/paginar-listas.util';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { EmployeeSearchDto } from './dto/employee-search.dto';
import { EmpleadosService } from './empleados.service';
import { SqlServerEmpleadosService } from './integrations/sql-server-empleados.service';
import { RevisarDescuentosService } from './integrations/revisar-descuentos.service';

@ApiTags('Empleados')
@Controller({ path: 'empleados', version: '1' })
export class EmpleadosController {
  constructor(
    private readonly empleadosService: EmpleadosService,
    private readonly sqlServerEmpleadosService: SqlServerEmpleadosService,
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

  // No hay alta manual de empleados: la única forma de que entren es esta sincronización con la base
  // de datos de empleados. Lee esa base, compara y actualiza empleados, detecta retiros y cruza los
  // retirados con sus diademas para proponer casos de posible descuento.
  @Roles(RolNombre.ADMIN_SISTEMA)
  @Post('sincronizar')
  async sincronizar() {
    const sincronizacionCubo = await this.sqlServerEmpleadosService.sincronizarDesdeSqlServer();
    const analisisDescuentos = await this.revisarDescuentosService.analizarCasosDescuento();
    // La clave sigue llamándose sincronizacionCubo: es contrato con el frontend (ver API_FRONTEND.md).
    return { sincronizacionCubo, analisisDescuentos };
  }

  // Re-corre solo el cruce empleados-retirados/diademas contra lo que ya hay en BD,
  // sin volver a leer la base de empleados (útil si cambiaste las palabras clave de clasificación).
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