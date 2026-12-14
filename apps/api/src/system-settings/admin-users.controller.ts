import { Body, Controller, Get, Inject, Param, Patch, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { AdminUsersService } from './admin-users.service.js';

const updateUserStatusSchema = z.object({
  status: z.enum(['active', 'disabled']),
  reason: z.string().trim().max(300).optional()
});

function hasValidAdminServiceToken(request: Request): boolean {
  const configured = process.env.MAXSOCIAL_ADMIN_SERVICE_TOKEN?.trim();
  if (!configured || configured.length < 16) return false;
  const raw = request.headers['x-admin-service-token'];
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (!candidate || typeof candidate !== 'string') return false;
  const a = createHash('sha256').update(candidate.trim()).digest();
  const b = createHash('sha256').update(configured).digest();
  return timingSafeEqual(a, b);
}

@Controller('admin/users')
export class AdminUsersController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AdminUsersService) private readonly adminUsers: AdminUsersService
  ) {}

  private async resolveActor(request: Request): Promise<{ actorUserId: string | null; isService: boolean }> {
    if (hasValidAdminServiceToken(request)) {
      return { actorUserId: null, isService: true };
    }
    const session = await this.auth.requireSession(request);
    return { actorUserId: session.userId, isService: false };
  }

  @Get('access')
  async access(@Req() request: Request) {
    const { actorUserId, isService } = await this.resolveActor(request);
    if (isService) return { allowed: true };
    const allowed = await this.adminUsers.isPlatformAdmin(actorUserId!);
    return { allowed };
  }

  @Get('overview')
  async overview(@Req() request: Request) {
    const { actorUserId, isService } = await this.resolveActor(request);
    return this.adminUsers.getOverview(actorUserId, isService);
  }

  @Get('tasks')
  async tasks(
    @Req() request: Request,
    @Query('status') status?: string,
    @Query('kind') kind?: string
  ) {
    const { actorUserId, isService } = await this.resolveActor(request);
    return this.adminUsers.listRecentTasks(actorUserId, { status, kind }, isService);
  }

  @Get()
  async list(
    @Req() request: Request,
    @Query('q') q?: string,
    @Query('status') status?: 'all' | 'active' | 'disabled'
  ) {
    const { actorUserId, isService } = await this.resolveActor(request);
    return this.adminUsers.listUsers(actorUserId, { q, status }, isService);
  }

  @Get(':userId')
  async detail(@Req() request: Request, @Param('userId') userId: string) {
    const { actorUserId, isService } = await this.resolveActor(request);
    return this.adminUsers.getUserDetail(actorUserId, userId, isService);
  }

  @Patch(':userId/status')
  async updateStatus(
    @Req() request: Request,
    @Param('userId') userId: string,
    @Body() body: unknown
  ) {
    const { actorUserId, isService } = await this.resolveActor(request);
    const input = parseBody(updateUserStatusSchema, body);
    return this.adminUsers.updateUserStatus(actorUserId, userId, input, isService);
  }
}
