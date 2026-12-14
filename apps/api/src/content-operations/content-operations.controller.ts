import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  confirmContentPlanInputSchema,
  createContentSeriesInputSchema,
  generateContentPlanInputSchema,
  seriesizeContentProjectInputSchema,
  updateContentProjectOperationsInputSchema,
  updateContentSeriesInputSchema,
  upsertContentStrategyInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { ContentOperationsService } from './content-operations.service.js';

@Controller()
export class ContentOperationsController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(ContentOperationsService) private readonly contentOperations: ContentOperationsService
  ) {}

  @Get('workspaces/:workspaceId/content-strategies')
  async listStrategies(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.listStrategies(session.userId, workspaceId);
  }

  @Post('content-strategies/upsert')
  async upsertStrategy(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.upsertStrategy(
      session.userId,
      parseBody(upsertContentStrategyInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/content-series')
  async listSeries(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.listSeries(session.userId, workspaceId);
  }

  @Post('content-series')
  async createSeries(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.createSeries(
      session.userId,
      parseBody(createContentSeriesInputSchema, body)
    );
  }

  @Patch('content-series/:seriesId')
  async updateSeries(
    @Req() request: Request,
    @Param('seriesId') seriesId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.updateSeries(
      session.userId,
      seriesId,
      parseBody(updateContentSeriesInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/content-inventory')
  async getInventory(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.getInventory(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/content-plans')
  async listPlans(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.listPlans(session.userId, workspaceId);
  }

  @Post('content-plans/generate')
  async generatePlan(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.generatePlan(
      session.userId,
      parseBody(generateContentPlanInputSchema, body)
    );
  }

  @Post('content-plans/:planId/confirm')
  async confirmPlan(
    @Req() request: Request,
    @Param('planId') planId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.confirmPlan(
      session.userId,
      planId,
      parseBody(confirmContentPlanInputSchema, body)
    );
  }

  @Patch('content-projects/:projectId/operations')
  async updateProjectOperations(
    @Req() request: Request,
    @Param('projectId') projectId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.updateProjectOperations(
      session.userId,
      projectId,
      parseBody(updateContentProjectOperationsInputSchema, body)
    );
  }

  @Post('content-projects/:projectId/seriesize')
  async seriesizeProject(
    @Req() request: Request,
    @Param('projectId') projectId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.contentOperations.seriesizeProject(
      session.userId,
      projectId,
      parseBody(seriesizeContentProjectInputSchema, body)
    );
  }
}
