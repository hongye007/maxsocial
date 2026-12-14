import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Req,
  UnauthorizedException
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { MobileTelegramCaptureService } from './mobile-telegram-capture.service.js';

const mobileCaptureBodySchema = z.object({
  text: z.string().trim().min(1).max(4000),
  note: z.string().trim().max(1000).optional(),
  workspaceId: z.string().trim().min(1).max(128).optional(),
  secret: z.string().trim().min(1).max(256).optional(),
  notifyTelegram: z.boolean().optional(),
  chatId: z.string().trim().min(1).max(64).optional()
});

@Controller()
export class MobileTelegramCaptureController {
  constructor(
    @Inject(MobileTelegramCaptureService)
    private readonly captureService: MobileTelegramCaptureService,
    @Inject(AuthService)
    private readonly authService: AuthService
  ) {}

  @Get('integrations/mobile-capture/status')
  async getStatus(@Req() request: Request) {
    await this.requireCaptureAuth(request);
    return this.captureService.getStatus();
  }

  @Post('integrations/mobile-capture')
  async capture(@Req() request: Request, @Body() body: unknown) {
    const parsed = parseBody(mobileCaptureBodySchema, body);
    const auth = await this.requireCaptureAuth(request, parsed.secret);
    return this.captureService.capture({
      text: parsed.text,
      note: parsed.note,
      // Personal token strictly locks capture to its owning workspace & user (ignores spoofed workspaceId)
      workspaceId: auth.kind === 'personal' ? auth.workspaceId : parsed.workspaceId,
      actorUserId: auth.kind === 'personal' ? auth.actorUserId : undefined,
      source: 'mobile_shortcut',
      notifyTelegram: parsed.notifyTelegram,
      replyChatId: parsed.chatId
    });
  }

  @Get('workspaces/:workspaceId/mobile-capture/token')
  async getPersonalToken(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.captureService.getOrCreatePersonalToken(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/mobile-capture/token/rotate')
  async rotatePersonalToken(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.captureService.rotatePersonalToken(session.userId, workspaceId);
  }

  private async requireCaptureAuth(request: Request, bodySecret?: string) {
    const authHeader = request.headers.authorization;
    const bearer =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : undefined;
    const headerSecret =
      typeof request.headers['x-capture-secret'] === 'string'
        ? request.headers['x-capture-secret'].trim()
        : undefined;

    const candidate = bearer || headerSecret || bodySecret;
    const resolved = await this.captureService.resolveCaptureSecret(candidate);
    if (!resolved) {
      throw new UnauthorizedException('无效的采集密钥（请在「设置 → 账号与登录」查看或轮转你的个人快捷指令密钥）。');
    }
    return resolved;
  }
}
