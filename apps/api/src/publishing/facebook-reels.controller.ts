import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { facebookPageIdSchema } from './facebook-reels-api.js';
import { FacebookReelsService } from './facebook-reels.service.js';

const attemptIdSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const channelRoute = 'workspaces/:workspaceId/channels/:channelId/facebook';
const jobRoute = 'workspaces/:workspaceId/publish-jobs/:jobId/facebook';

@Controller()
export class FacebookReelsController {
  constructor(@Inject(AuthService) private readonly auth: AuthService, @Inject(FacebookReelsService) private readonly facebook: FacebookReelsService) {}

  @Post(channelRoute + '/authorize')
  async authorize(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('channelId') channelId: string) {
    return this.facebook.authorize((await this.auth.requireSession(req)).userId, workspaceId, channelId);
  }

  @Get('publishing/facebook/oauth/callback')
  async callback(@Res() response: Response, @Query('state') state: unknown, @Query('code') code: unknown) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.type('text/plain');
    try {
      const input = z.object({ state: z.string(), code: z.string() }).parse({ state, code });
      await this.facebook.completeAuthorization(input.state, input.code);
      response.send('Facebook 授权已完成。返回 MaxSocial，加载并选择要绑定的公共主页。\nFacebook authorized. Return to MaxSocial to load and select a Page.');
    } catch {
      response.status(400).send('Facebook 授权未完成。请返回 MaxSocial 重新连接。\nFacebook authorization was not completed. Return to MaxSocial to reconnect.');
    }
  }

  @Get(channelRoute + '/pages/:attemptId')
  async pages(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('channelId') channelId: string, @Param('attemptId') attemptId: string) {
    const session = await this.auth.requireSession(req);
    return this.facebook.listPages(session.userId, workspaceId, channelId, parseBody(attemptIdSchema, attemptId));
  }

  @Post(channelRoute + '/connect')
  async connect(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('channelId') channelId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(z.object({ attemptId: attemptIdSchema, pageId: facebookPageIdSchema }).strict(), body);
    return this.facebook.connectPage(session.userId, workspaceId, channelId, input.attemptId, input.pageId);
  }

  @Post(jobRoute + '/publish')
  async publish(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('jobId') jobId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    parseBody(z.object({ confirmation: z.literal('CONFIRM_FACEBOOK_REEL') }).strict(), body);
    return this.facebook.publish(session.userId, workspaceId, jobId);
  }

  @Post(jobRoute + '/check')
  async check(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('jobId') jobId: string) {
    return this.facebook.check((await this.auth.requireSession(req)).userId, workspaceId, jobId);
  }
}
