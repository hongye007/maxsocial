import {CreatorExecutionService} from '../creator-projects/creator-execution.service.js';
import {creatorLaunchSchema} from '@maxsocial/shared';
import { Body, Controller, Get, Inject, Param, Post, Query, Req, StreamableFile } from '@nestjs/common';
import type { Request } from 'express';
import {
  preparedProjectCheckInputSchema,
  createContentProjectInputSchema,
  archiveContentProjectInputSchema,
  renameContentProjectInputSchema,
  createProjectMediaTaskInputSchema,
  createWorkFromAgentInputSchema,
  createWorkFromInspirationInputSchema,
  generateVariantsInputSchema,
  reviewAssetInputSchema,
  releaseTargetsInputSchema,
  workRevisionRequestInputSchema,
  saveContentVersionInputSchema,
  updateContentVariantReviewInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { ProjectService } from './project.service.js';

@Controller()
export class ProjectController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(CreatorExecutionService) private readonly execution:CreatorExecutionService,
    @Inject(ProjectService) private readonly projectService: ProjectService
  ) {}

  @Post('content-projects')
  async createProject(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.createProject(
      session.userId,
      parseBody(createContentProjectInputSchema, body)
    );
  }

  @Post('content-projects/from-agent')
  async createWorkFromAgent(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.createWorkFromAgent(
      session.userId,
      parseBody(createWorkFromAgentInputSchema, body)
    );
  }

  @Post('content-projects/from-inspiration')
  async createWorkFromInspiration(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.createWorkFromInspiration(
      session.userId,
      parseBody(createWorkFromInspirationInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/content-projects')
  async listProjects(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Query('includeArchived') includeArchived?: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.projectService.listProjects(session.userId, workspaceId, includeArchived === 'true');
  }

  @Post('workspaces/:workspaceId/content-projects/:projectId/archive')
  async archiveProject(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.projectService.archiveProject(
      session.userId,
      workspaceId,
      projectId,
      parseBody(archiveContentProjectInputSchema, { workspaceId, ...(body ?? {}) })
    );
  }

  @Post('workspaces/:workspaceId/content-projects/:projectId/restore')
  async restoreProject(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.projectService.restoreProject(session.userId, workspaceId, projectId);
  }

  @Post('workspaces/:workspaceId/content-projects/:projectId/release-targets')
  async addReleaseTargets(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.addReleaseTargets(session.userId, workspaceId, projectId, parseBody(releaseTargetsInputSchema, body ?? {}));
  }

  @Post('workspaces/:workspaceId/content-projects/:projectId/revision-requests')
  async requestRevision(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.requestRevision(session.userId, workspaceId, projectId, parseBody(workRevisionRequestInputSchema, body ?? {}));
  }

  @Post('workspaces/:workspaceId/content-projects/:projectId/revision-requests/withdraw')
  async withdrawRevision(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string) {
    const session = await this.authService.requireSession(request);
    return this.projectService.withdrawRevision(session.userId, workspaceId, projectId);
  }

  @Post('workspaces/:workspaceId/content-projects/:projectId/rename')
  async renameProject(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.projectService.renameProject(
      session.userId,
      workspaceId,
      projectId,
      parseBody(renameContentProjectInputSchema, { workspaceId, ...(body ?? {}) })
    );
  }

  @Get('workspaces/:workspaceId/ai-task-runs')
  async listAiTaskRuns(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.projectService.listAiTaskRuns(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/ai-task-runs/:runId/diagnostics')
  async getAiTaskRunDiagnostics(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('runId') runId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.projectService.getAiTaskRunDiagnostics(session.userId, workspaceId, runId);
  }

  @Post('workspaces/:workspaceId/ai-task-runs/:runId/retry')
  async retryAiTaskRun(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('runId') runId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.projectService.retryAiTaskRun(session.userId, workspaceId, runId);
  }

  @Get('workspaces/:workspaceId/content-projects/:projectId')
  async getProject(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.projectService.getProject(session.userId, workspaceId, projectId);
  }

  @Get('workspaces/:workspaceId/content-projects/:projectId/work-detail')
  async getWorkDetail(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.projectService.getWorkDetail(session.userId, workspaceId, projectId);
  }

  @Get('workspaces/:workspaceId/content-projects/:projectId/production-preflight')
  async productionPreflight(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string) {
    const session = await this.authService.requireSession(request);
    return this.projectService.getProductionPreflight(session.userId, workspaceId, projectId);
  }

  @Post('workspaces/:workspaceId/content-projects/:projectId/preparation-checks')
  async preparationCheck(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string, @Body() body: unknown) {
    return this.projectService.checkPreparedProject((await this.authService.requireSession(request)).userId, workspaceId, projectId, parseBody(preparedProjectCheckInputSchema, body));
  }

  @Post('workspaces/:workspaceId/content-projects/:projectId/assets/:assetId/review')
  async reviewAsset(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string, @Param('assetId') assetId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.reviewAsset(session.userId, workspaceId, projectId, assetId, parseBody(reviewAssetInputSchema, body));
  }

  @Get('workspaces/:workspaceId/content-projects/:projectId/assets/:assetId/content')
  async assetContent(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string, @Param('assetId') assetId: string) {
    const session = await this.authService.requireSession(request);
    const { asset, stream } = await this.projectService.readAssetContent(session.userId, workspaceId, projectId, assetId);
    return new StreamableFile(stream, { type: asset.contentType, length: asset.byteSize, disposition: `inline; filename*=UTF-8''${encodeURIComponent(asset.filename)}` });
  }

  @Post('content-projects/generate-variants')
  async generateVariants(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.generateVariants(
      session.userId,
      parseBody(generateVariantsInputSchema, body)
    );
  }

  @Post('content-project-media-tasks')
  async createProjectMediaTask(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    if((body as Record<string,unknown>)?.contractVersion==='ms20-domain.v1')return this.execution.launch(session.userId,parseBody(creatorLaunchSchema,body));
    return this.projectService.createProjectMediaTask(
      session.userId,
      parseBody(createProjectMediaTaskInputSchema, body)
    );
  }

  @Post('content-versions')
  async saveVersion(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.saveVersion(
      session.userId,
      parseBody(saveContentVersionInputSchema, body)
    );
  }

  @Post('content-variant-review')
  async updateVariantReview(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.projectService.updateVariantReview(
      session.userId,
      parseBody(updateContentVariantReviewInputSchema, body)
    );
  }
}
