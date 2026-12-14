import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  createPromptTemplateVersionInputSchema,
  updateAiProviderInputSchema,
  updateAiProviderRouteInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { AiConsoleService } from './ai-console.service.js';

@Controller('workspaces/:workspaceId/ai-console')
export class AiConsoleController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(AiConsoleService) private readonly aiConsoleService: AiConsoleService
  ) {}

  @Get('summary')
  async getSummary(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.getSummary(session.userId, workspaceId);
  }

  @Get('providers')
  async listProviders(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.listProviders(session.userId, workspaceId);
  }

  @Get('provider-routes')
  async listProviderRoutes(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.listProviderRoutes(session.userId, workspaceId);
  }

  @Get('provider-readiness')
  async getProviderReadiness(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.getProviderReadiness(session.userId, workspaceId);
  }

  @Patch('provider-routes/:capability')
  async updateProviderRoute(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('capability') capability: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.updateProviderRoute(
      session.userId,
      workspaceId,
      capability,
      parseBody(updateAiProviderRouteInputSchema, body)
    );
  }

  @Patch('providers/:providerId')
  async updateProvider(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('providerId') providerId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.updateProvider(
      session.userId,
      workspaceId,
      providerId,
      parseBody(updateAiProviderInputSchema, body)
    );
  }

  @Post('providers/:providerId/health-check')
  async checkProviderHealth(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('providerId') providerId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.checkProviderHealth(session.userId, workspaceId, providerId);
  }

  @Get('prompt-templates')
  async listPromptTemplates(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.listPromptTemplates(session.userId, workspaceId);
  }

  @Post('prompt-templates')
  async createPromptTemplateVersion(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.createPromptTemplateVersion(
      session.userId,
      workspaceId,
      parseBody(createPromptTemplateVersionInputSchema, body)
    );
  }

  @Get('model-catalog')
  async listModelCatalog(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.listModelCatalog(session.userId, workspaceId);
  }

  @Get('cost-ledger')
  async listCostLedger(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.aiConsoleService.listCostLedger(session.userId, workspaceId);
  }
}
