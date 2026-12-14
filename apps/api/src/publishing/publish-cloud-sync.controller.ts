import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  publishCloudClearLocalInputSchema,
  publishCloudSyncRestoreInputSchema
} from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { PublishCloudSyncService } from './publish-cloud-sync.service.js';

@Controller()
export class PublishCloudSyncController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(PublishCloudSyncService) private readonly cloudSyncService: PublishCloudSyncService
  ) {}

  @Get('workspaces/:workspaceId/publishing/cloud-sync/status')
  async status(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.cloudSyncService.getStatus(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/publishing/cloud-sync/push')
  async push(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.cloudSyncService.pushToCloud(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/publishing/cloud-sync/clear-local')
  async clearLocal(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    parseBody(publishCloudClearLocalInputSchema, body);
    return this.cloudSyncService.clearLocalCache(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/publishing/cloud-sync/restore')
  async restore(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    const input = parseBody(publishCloudSyncRestoreInputSchema, body);
    return this.cloudSyncService.restoreFromCloud(session.userId, workspaceId, input.snapshotKey);
  }
}
