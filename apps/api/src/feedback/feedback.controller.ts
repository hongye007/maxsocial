import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { feedbackWindowSchema, saveFeedbackReviewInputSchema, createFeedbackProposalInputSchema } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { FeedbackService } from './feedback.service.js';
@Controller('workspaces/:workspaceId')
export class FeedbackController {
  constructor(@Inject(AuthService) private readonly auth: AuthService, @Inject(FeedbackService) private readonly feedback: FeedbackService) {}
  @Get('feedback-candidates')
  async candidates(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: Record<string, string>) {
    const session = await this.auth.requireSession(req);
    return this.feedback.candidates(session.userId, workspaceId, query.windowStart || query.windowEnd ? parseBody(feedbackWindowSchema, query) : undefined);
  }
  @Get('feedback-reviews')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string) { return this.feedback.list((await this.auth.requireSession(req)).userId, workspaceId); }
  @Post('feedback-reviews')
  async save(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) { return this.feedback.save((await this.auth.requireSession(req)).userId, workspaceId, parseBody(saveFeedbackReviewInputSchema, body)); }
  @Post('feedback-reviews/:reviewId/proposals')
  async propose(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('reviewId') reviewId: string, @Body() body: unknown) { return this.feedback.propose((await this.auth.requireSession(req)).userId, workspaceId, reviewId, parseBody(createFeedbackProposalInputSchema, body)); }
}
