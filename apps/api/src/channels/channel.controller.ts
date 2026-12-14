import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  createChannelInputSchema,
  telegramConnectPollInputSchema,
  updateChannelInputSchema,
  upsertVirtualTeamInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { ChannelService } from './channel.service.js';

@Controller()
export class ChannelController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(ChannelService) private readonly channelService: ChannelService
  ) {}

  @Get('channel-providers')
  listProviders() {
    return this.channelService.listProviders();
  }

  @Get('channel-provider-execution-queue')
  listProviderExecutionQueue() {
    return this.channelService.listProviderExecutionQueue();
  }

  @Get('workspaces/:workspaceId/channels')
  async listChannels(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.channelService.listChannels(session.userId, workspaceId);
  }

  @Post('channels')
  async createChannel(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.channelService.createChannel(session.userId, parseBody(createChannelInputSchema, body));
  }

  @Get('workspaces/:workspaceId/channels/:channelId')
  async getChannel(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('channelId') channelId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.channelService.getChannel(session.userId, workspaceId, channelId);
  }

  @Patch('workspaces/:workspaceId/channels/:channelId')
  async updateChannel(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('channelId') channelId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.channelService.updateChannel(
      session.userId,
      workspaceId,
      channelId,
      parseBody(updateChannelInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/channels/:channelId/credential/refresh')
  async refreshChannelCredential(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('channelId') channelId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.channelService.refreshChannelCredential(session.userId, workspaceId, channelId);
  }

  @Post('workspaces/:workspaceId/channels/:channelId/test')
  async testChannelApi(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('channelId') channelId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.channelService.testChannelApi(session.userId, workspaceId, channelId);
  }

  @Post('workspaces/:workspaceId/telegram-connect/start')
  async startTelegramConnect(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.channelService.startTelegramConnect(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/telegram-connect/poll')
  async pollTelegramConnect(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.channelService.pollTelegramConnect(
      session.userId,
      workspaceId,
      parseBody(telegramConnectPollInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/channels/:channelId/virtual-team')
  async upsertVirtualTeam(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('channelId') channelId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.channelService.upsertVirtualTeam(
      session.userId,
      workspaceId,
      channelId,
      parseBody(upsertVirtualTeamInputSchema, body)
    );
  }
}
