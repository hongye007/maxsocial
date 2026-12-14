import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { updateEvolutionRuleInputSchema } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { RetrospectiveService } from './retrospective.service.js';

@Controller('workspaces/:workspaceId')
export class RetrospectiveController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(RetrospectiveService) private readonly retrospective: RetrospectiveService
  ) {}

  @Get('projects/:projectId/retrospectives')
  async listForProject(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string
  ) {
    const session = await this.auth.requireSession(req);
    return this.retrospective.listForProject(session.userId, workspaceId, projectId);
  }

  @Post('projects/:projectId/retrospectives/run')
  async runForProject(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string
  ) {
    const session = await this.auth.requireSession(req);
    return this.retrospective.runManual(session.userId, workspaceId, projectId);
  }

  @Post('retrospectives/:retrospectiveId/proposals/:proposalId/adopt')
  async adoptProposal(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('retrospectiveId') retrospectiveId: string,
    @Param('proposalId') proposalId: string
  ) {
    const session = await this.auth.requireSession(req);
    return this.retrospective.adoptProposal(session.userId, workspaceId, retrospectiveId, proposalId);
  }

  @Post('retrospectives/:retrospectiveId/proposals/:proposalId/dismiss')
  async dismissProposal(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('retrospectiveId') retrospectiveId: string,
    @Param('proposalId') proposalId: string
  ) {
    const session = await this.auth.requireSession(req);
    return this.retrospective.dismissProposal(session.userId, workspaceId, retrospectiveId, proposalId);
  }

  @Get('evolution-rules')
  async listRules(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    return this.retrospective.listRules(session.userId, workspaceId);
  }

  @Patch('evolution-rules/:ruleId')
  async updateRule(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('ruleId') ruleId: string,
    @Body() body: unknown
  ) {
    const session = await this.auth.requireSession(req);
    return this.retrospective.updateRule(
      session.userId,
      workspaceId,
      ruleId,
      parseBody(updateEvolutionRuleInputSchema, body)
    );
  }
}
