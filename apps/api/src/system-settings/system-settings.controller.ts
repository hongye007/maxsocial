import { Body, Controller, Get, Inject, Param, Patch, Req } from '@nestjs/common';
import type { Request } from 'express';
import { updateSystemSettingsInputSchema } from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { SystemSettingsService } from './system-settings.service.js';

@Controller()
export class SystemSettingsController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(SystemSettingsService) private readonly systemSettingsService: SystemSettingsService
  ) {}

  @Get('workspaces/:workspaceId/system-settings')
  async getSystemSettings(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.systemSettingsService.getWorkspaceSettings(session.userId, workspaceId);
  }

  @Patch('workspaces/:workspaceId/system-settings')
  async updateSystemSettings(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.systemSettingsService.updateWorkspaceSettings(
      session.userId,
      workspaceId,
      parseBody(updateSystemSettingsInputSchema, body)
    );
  }
}
