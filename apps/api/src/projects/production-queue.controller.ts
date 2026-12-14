import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { saveProductionDefaultInputSchema, enqueueProductionBatchInputSchema, productionBatchSelectionInputSchema, batchPreparationChecksInputSchema, queueRecoveryInputSchema } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { ProductionQueueService } from './production-queue.service.js';

@Controller('workspaces/:workspaceId')
export class ProductionQueueController {
  constructor(@Inject(AuthService) private readonly auth: AuthService, @Inject(ProductionQueueService) private readonly queue: ProductionQueueService) {}
  @Get('production-queue')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string) { return this.queue.queue((await this.auth.requireSession(req)).userId, workspaceId); }
  @Get('production-defaults')
  async defaults(@Req() req: Request, @Param('workspaceId') workspaceId: string) { return this.queue.defaults((await this.auth.requireSession(req)).userId, workspaceId); }
  @Post('production-defaults')
  async save(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) { return this.queue.saveDefault((await this.auth.requireSession(req)).userId, workspaceId, parseBody(saveProductionDefaultInputSchema, body)); }
  @Post('production-batches')
  async enqueue(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) { return this.queue.enqueue((await this.auth.requireSession(req)).userId, workspaceId, parseBody(enqueueProductionBatchInputSchema, body)); }
  @Post('production-batches/preview')
  async preview(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) { return this.queue.preview((await this.auth.requireSession(req)).userId, workspaceId, parseBody(productionBatchSelectionInputSchema, body)); }
  @Post('production-queue/preparation-checks')
  async inspect(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) { return this.queue.checkBatch((await this.auth.requireSession(req)).userId, workspaceId, parseBody(batchPreparationChecksInputSchema, body)); }
  @Post('production-queue/recovery')
  async recover(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) { return this.queue.recoverBatch((await this.auth.requireSession(req)).userId, workspaceId, parseBody(queueRecoveryInputSchema, body)); }
  @Post('content-projects/:projectId/confirm-production-topic')
  async confirm(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string, @Body() body: unknown) {
    parseBody(z.object({ confirmation: z.literal('CONFIRM_PRODUCTION_TOPIC') }), body);
    return this.queue.confirmTopic((await this.auth.requireSession(req)).userId, workspaceId, projectId);
  }
}
