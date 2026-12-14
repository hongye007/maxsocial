import { Controller, Get, Inject } from '@nestjs/common';
import { createHealthStatus } from '@maxsocial/shared';

import { PrismaService } from './prisma.service.js';

@Controller('health')
export class HealthController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  getHealth() {
    return createHealthStatus('api');
  }

  @Get('db')
  async getDatabaseHealth() {
    await this.prisma.$queryRaw`SELECT 1`;
    return createHealthStatus('database');
  }
}
