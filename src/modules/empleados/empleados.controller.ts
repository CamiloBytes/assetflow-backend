import { Body, Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateEmpleadoDto } from './dto/create-empleado.dto';
import { SincronizarEmpleadosDto } from './dto/sincronizar-empleados.dto';
import { EmpleadosService } from './empleados.service';
import { ExcelEmpleadosService } from './integrations/excel-empleados.service';

@Controller({ path: 'empleados', version: '1' })
export class EmpleadosController {
  constructor(
    private readonly empleadosService: EmpleadosService,
    private readonly excelEmpleadosService: ExcelEmpleadosService,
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

  // Dispara manualmente la sincronización desde el archivo del cubo/Excel de RRHH.
  // A futuro esto se reemplaza por un cron (@nestjs/schedule) o se dispara desde el conector real.
  @Roles(RolNombre.ADMIN_SISTEMA)
  @Post('sincronizar')
  sincronizar(@Body() dto: SincronizarEmpleadosDto) {
    return this.excelEmpleadosService.sincronizarDesdeArchivo(dto.filePath);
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