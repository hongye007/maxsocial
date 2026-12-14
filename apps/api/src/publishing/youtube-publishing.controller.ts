import { Body, Controller, Get, Inject, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { YouTubePublishingService } from './youtube-publishing.service.js';
import { youtubeOAuthInput } from './youtube-oauth-settings.js';

@Controller()
export class YouTubePublishingController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(YouTubePublishingService) private readonly youtube: YouTubePublishingService
  ) {}

  @Get('workspaces/:workspaceId/youtube/oauth-settings')
  async oauthSettings(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    return this.youtube.oauthSettings((await this.auth.requireSession(req)).userId, workspaceId);
  }

  @Put('workspaces/:workspaceId/youtube/oauth-settings')
  async saveOAuthSettings(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    return this.youtube.saveOAuthSettings(session.userId, workspaceId, parseBody(youtubeOAuthInput, body));
  }

  @Post('workspaces/:workspaceId/channels/:channelId/youtube/authorize')
  async authorize(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('channelId') channelId: string) {
    return this.youtube.authorize((await this.auth.requireSession(req)).userId, workspaceId, channelId);
  }

  @Get('publishing/youtube/oauth/callback')
  async callback(@Res() response: Response, @Query('state') state: unknown, @Query('code') code: unknown) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.type('text/plain');
    try {
      const input = z.object({ state: z.string(), code: z.string() }).parse({ state, code });
      await this.youtube.completeAuthorization(input.state, input.code);
      response.send('YouTube 频道已连接。返回 MaxSocial，刷新发布账号。\nYouTube channel connected. Return to MaxSocial and refresh publishing accounts.');
    } catch {
      response.status(400).send('YouTube 授权未完成。请返回 MaxSocial，确认频道后重新连接。\nYouTube authorization was not completed. Return to MaxSocial and reconnect the channel.');
    }
  }

  @Post('workspaces/:workspaceId/publish-jobs/:jobId/youtube/upload')
  async upload(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('jobId') jobId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    parseBody(z.object({ confirmation: z.literal('CONFIRM_YOUTUBE_UPLOAD') }).strict(), body);
    return this.youtube.upload(session.userId, workspaceId, jobId);
  }

  @Post('workspaces/:workspaceId/publish-jobs/:jobId/youtube/check')
  async check(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('jobId') jobId: string) {
    return this.youtube.readStatus((await this.auth.requireSession(req)).userId, workspaceId, jobId);
  }
}
