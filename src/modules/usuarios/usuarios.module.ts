import { Module } from '@nestjs/common';
import { ActasGeneradorModule } from '../actas-generador/actas-generador.module';
import { ProfileController } from './profile.controller';
import { UsuariosController } from './usuarios.controller';
import { UsuariosService } from './usuarios.service';

@Module({
  imports: [ActasGeneradorModule],
  controllers: [UsuariosController, ProfileController],
  providers: [UsuariosService],
})
export class UsuariosModule {}
