import { Module } from '@nestjs/common';
import { CargaQuimicaController } from './infrastructure/controller/carga-quimica.controller.js';
import { CargaQuimicaService } from './application/carga-quimica.service.js';
import { PrismaService } from '../../infra/database/prisma.service.js';
import { StorageService } from '../../infra/storage/storage.service.js';

@Module({
  controllers: [CargaQuimicaController],
  providers: [CargaQuimicaService, PrismaService, StorageService],
})
export class CargaQuimicaModule {}
