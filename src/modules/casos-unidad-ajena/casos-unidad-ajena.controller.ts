import { Body, Controller, Get, Param, ParseIntPipe, Patch, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CasosUnidadAjenaService } from './casos-unidad-ajena.service';
import { ListarCasosUnidadAjenaQueryDto, ResolverCasoUnidadAjenaDto } from './dto/casos-unidad-ajena.dto';

@ApiTags('Casos de unidad ajena')
@Controller({ path: 'casos-unidad-ajena', version: '1' })
export class CasosUnidadAjenaController {
  constructor(private readonly casosService: CasosUnidadAjenaService) {}

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('CASOS_UNIDAD_AJENA_VER')
  @Get()
  @ApiOperation({ summary: 'Casos de revisión por entrega de una unidad distinta a la asignada' })
  listar(@Query() query: ListarCasosUnidadAjenaQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casosService.listar(query, user);
  }

  @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA)
  @Permiso('CASOS_UNIDAD_AJENA_VER')
  @Get(':id')
  @ApiOperation({ summary: 'Detalle del caso: unidades, titular, quién entregó, observación e historial' })
  obtener(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) {
    return this.casosService.obtener(id, user);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('CASOS_UNIDAD_AJENA_RESOLVER')
  @Patch(':id/resolver')
  @ApiOperation({ summary: 'Resolver el caso con una causa cerrada y su constancia' })
  resolver(@Param('id', ParseIntPipe) id: number, @Body() dto: ResolverCasoUnidadAjenaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casosService.resolver(id, dto, user.id);
  }
}
