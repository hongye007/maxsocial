import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  createCustomChannelInputSchema,
  customChannelContentInputSchema,
  customChannelPublishInputSchema,
  updateCustomChannelInputSchema
} from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { CustomChannelsService } from './custom-channels.service.js';

@Controller()
export class CustomChannelsController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(CustomChannelsService) private readonly customChannelsService: CustomChannelsService
  ) {}

  @Get('custom-channel-presets')
  listPresets() {
    return this.customChannelsService.listPresets();
  }

  @Get('workspaces/:workspaceId/custom-channels')
  async list(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Query('includeArchived') includeArchived?: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.customChannelsService.list(session.userId, workspaceId, includeArchived === 'true');
  }

  @Get('workspaces/:workspaceId/custom-channels/:id')
  async get(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.customChannelsService.get(session.userId, workspaceId, id);
  }

  @Post('workspaces/:workspaceId/custom-channels')
  async create(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.customChannelsService.create(
      session.userId,
      workspaceId,
      parseBody(createCustomChannelInputSchema, body)
    );
  }

  @Patch('workspaces/:workspaceId/custom-channels/:id')
  async update(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.customChannelsService.update(
      session.userId,
      workspaceId,
      id,
      parseBody(updateCustomChannelInputSchema, body)
    );
  }

  @Delete('workspaces/:workspaceId/custom-channels/:id')
  async archive(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.customChannelsService.archive(session.userId, workspaceId, id);
  }

  @Post('workspaces/:workspaceId/custom-channels/:id/validate')
  async validate(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.customChannelsService.validateAndPreview(
      session.userId,
      workspaceId,
      id,
      parseBody(customChannelContentInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/custom-channels/:id/test')
  async test(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.customChannelsService.testConnection(session.userId, workspaceId, id);
  }

  @Post('workspaces/:workspaceId/custom-channels/:id/publish')
  async publish(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.customChannelsService.publish(
      session.userId,
      workspaceId,
      id,
      parseBody(customChannelPublishInputSchema, body)
    );
  }
}
