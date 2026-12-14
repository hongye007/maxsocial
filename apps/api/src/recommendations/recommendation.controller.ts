import { TrendDigestService } from './trend-digest.service.js';
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {z} from 'zod';
import {
  createContentSourceMonitorInputSchema,
  evaluateTopicInputSchema,
  extractTopicDraftInputSchema,
  createInspirationItemInputSchema,
  createTopicInputSchema,
  createTopicFromCandidateInputSchema,
  githubTrendingQuerySchema,
  importGithubTrendingItemInputSchema,
  importPlatformTrendItemInputSchema,
  importSocialTrendItemInputSchema,
  parseExternalMediaInputSchema,
  platformTrendingQuerySchema,
  runRecommendationInputSchema,
  saveExternalMediaInputSchema,
  selectInspirationThumbnailInputSchema,
  socialTrendingQuerySchema,
  updateContentSourceMonitorInputSchema,
  updateInspirationIntentInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { GithubTrendingService } from './github-trending.service.js';
import { MediaCaptureService } from './media-capture.service.js';
import { PlatformTrendingService } from './platform-trending.service.js';
import { RecommendationService } from './recommendation.service.js';
import { SocialTrendingService } from './social-trending.service.js';

@Controller()
export class RecommendationController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(GithubTrendingService) private readonly githubTrendingService: GithubTrendingService,
    @Inject(MediaCaptureService) private readonly mediaCaptureService: MediaCaptureService,
    @Inject(PlatformTrendingService) private readonly platformTrendingService: PlatformTrendingService,
    @Inject(RecommendationService) private readonly recommendationService: RecommendationService,
    @Inject(SocialTrendingService) private readonly socialTrendingService: SocialTrendingService,
    @Inject(TrendDigestService) private readonly trendDigest: TrendDigestService
  ) {}

  @Get('workspaces/:workspaceId/trend-digest')
  async getDigest(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    return this.trendDigest.read((await this.authService.requireSession(request)).userId, workspaceId);
  }

  @Patch('workspaces/:workspaceId/trend-digest')
  async configureDigest(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const schedule = parseBody(z.object({
      enabled: z.boolean(),
      intervalHours: z.number().int().min(1).max(168),
      sources: z.array(z.enum(['douyin', 'github', 'x', 'youtube', 'hn'])).min(1).max(5).refine(sources => new Set(sources).size === sources.length),
      focusAreas: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
      keywords: z.array(z.string().trim().min(1).max(40)).max(12).optional()
    }).strict(), body);
    return this.trendDigest.configure((await this.authService.requireSession(request)).userId, workspaceId, schedule);
  }

  @Post('workspaces/:workspaceId/trend-digest/run')
  async runDigest(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    return this.trendDigest.run((await this.authService.requireSession(request)).userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/trend-digest/save')
  async saveFinding(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const payload = parseBody(z.object({
      url: z.string().url().max(2000),
      title: z.string().trim().max(200).optional(),
      summary: z.string().trim().max(1000).optional(),
      source: z.string().trim().max(32).optional()
    }).strict(), body);
    return this.trendDigest.saveFinding((await this.authService.requireSession(request)).userId, workspaceId, payload);
  }

  @Get('workspaces/:workspaceId/social-trending')
  async listSocialTrending(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Query() query: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.socialTrendingService.list(session.userId, workspaceId, parseBody(socialTrendingQuerySchema, query));
  }

  @Post('social-trending/import')
  async importSocialTrending(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.socialTrendingService.importAsInspiration(
      session.userId,
      parseBody(importSocialTrendItemInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/platform-trending')
  async listPlatformTrending(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Query() query: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.platformTrendingService.list(
      session.userId,
      workspaceId,
      parseBody(platformTrendingQuerySchema, query)
    );
  }

  @Post('platform-trending/import')
  async importPlatformTrending(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.platformTrendingService.importAsInspiration(
      session.userId,
      parseBody(importPlatformTrendItemInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/media-capture/parse')
  async parseExternalMedia(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.mediaCaptureService.parse(
      session.userId,
      workspaceId,
      parseBody(parseExternalMediaInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/media-capture/download')
  async downloadExternalMedia(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Query('token') token: string,
    @Query('inline') inline: string | undefined,
    @Res() res: Response
  ) {
    const session = await this.authService.requireSession(request);
    const parsedToken = parseBody(z.string().trim().min(10).max(128), token);
    await this.mediaCaptureService.streamDownload(
      session.userId,
      workspaceId,
      parsedToken,
      res,
      inline === '1' || inline === 'true'
    );
  }

  @Post('media-capture/save')
  async saveExternalMedia(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.mediaCaptureService.saveAsInspiration(
      session.userId,
      parseBody(saveExternalMediaInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/media-capture/reclassify-untagged')
  async reclassifyUntaggedInspirations(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const limit =
      body && typeof body === 'object' && 'limit' in body && typeof (body as { limit?: unknown }).limit === 'number'
        ? (body as { limit: number }).limit
        : 20;
    return this.mediaCaptureService.reclassifyUntaggedInspirations(session.userId, workspaceId, limit);
  }

  @Get('workspaces/:workspaceId/github-trending')
  async listGithubTrending(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Query() query: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.githubTrendingService.list(session.userId, workspaceId, parseBody(githubTrendingQuerySchema, query));
  }

  @Post('github-trending/import')
  async importGithubTrending(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.githubTrendingService.importAsInspiration(
      session.userId,
      parseBody(importGithubTrendingItemInputSchema, body)
    );
  }

  @Post('inspiration-items')
  async createInspirationItem(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.createInspirationItem(
      session.userId,
      parseBody(createInspirationItemInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/inspiration-items')
  async listInspirationItems(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.listInspirationItems(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/inspiration-items/:itemId/sources')
  async addInspirationSource(
    @Req() request: Request, @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string, @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const input = parseBody(z.object({
      url: z.url({ protocol: /^https?$/ }).max(2000),
      title: z.string().trim().min(1).max(200),
      expectedUpdatedAt: z.string().datetime()
    }).strict(), body);
    return this.recommendationService.addInspirationSource(session.userId, workspaceId, itemId, input);
  }

  @Patch('workspaces/:workspaceId/inspiration-items/:itemId/archive')
  async archiveInspiration(@Req() request:Request,@Param('workspaceId') workspaceId:string,@Param('itemId') itemId:string,@Body() body:unknown){
    const session=await this.authService.requireSession(request);
    return this.recommendationService.archiveInspiration(session.userId,workspaceId,itemId,parseBody(z.object({archived:z.boolean(),expectedUpdatedAt:z.string().datetime()}).strict(),body));
  }

  @Delete('workspaces/:workspaceId/inspiration-items/:itemId')
  async deleteInspiration(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.deleteInspiration(session.userId, workspaceId, itemId);
  }

  @Post('workspaces/:workspaceId/inspiration-items/:itemId/media-prepare')
  async prepareInspirationMedia(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const parsed = parseBody(z.object({ refresh: z.boolean().optional() }).strict(), body ?? {});
    return this.mediaCaptureService.prepareInspirationMedia(
      session.userId,
      workspaceId,
      itemId,
      Boolean(parsed.refresh)
    );
  }

  @Patch('workspaces/:workspaceId/inspiration-items/:itemId/intent')
  async updateInspirationIntent(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const parsed = parseBody(updateInspirationIntentInputSchema, body);
    return this.recommendationService.updateInspirationIntent(
      session.userId,
      workspaceId,
      itemId,
      parsed.intent
    );
  }

  @Post('workspaces/:workspaceId/inspiration-items/:itemId/thumbnail/extract')
  async extractInspirationThumbnail(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const parsed = parseBody(z.object({ force: z.boolean().optional() }).strict(), body ?? {});
    return this.mediaCaptureService.extractInspirationThumbnail(
      session.userId,
      workspaceId,
      itemId,
      Boolean(parsed.force)
    );
  }

  @Post('workspaces/:workspaceId/inspiration-items/:itemId/video-cache')
  async uploadInspirationVideoCache(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string
  ) {
    const session = await this.authService.requireSession(request);
    const chunks: Buffer[] = [];
    let total = 0;
    const maxBytes = 100 * 1024 * 1024;
    await new Promise<void>((resolve, reject) => {
      request.on('data', (chunk: Buffer) => {
        total += chunk.byteLength;
        if (total > maxBytes) {
          reject(new Error('视频文件超过 100MB 限制。'));
          return;
        }
        chunks.push(Buffer.from(chunk));
      });
      request.on('end', () => resolve());
      request.on('error', (err) => reject(err));
    });
    return this.mediaCaptureService.uploadInspirationVideoCache(
      session.userId,
      workspaceId,
      itemId,
      Buffer.concat(chunks)
    );
  }

  @Post('workspaces/:workspaceId/inspiration-items/:itemId/thumbnail/upload')
  async uploadInspirationThumbnails(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const parsed = parseBody(
      z.object({
        selectedIndex: z.number().int().min(0).max(11),
        candidates: z.array(
          z.object({
            index: z.number().int().min(0).max(11),
            timestampMs: z.number().int().nonnegative(),
            score: z.number(),
            width: z.number().int().positive().optional(),
            height: z.number().int().positive().optional(),
            dataBase64: z.string().min(32).max(900_000)
          }).strict()
        ).min(1).max(8)
      }).strict(),
      body
    );
    return this.mediaCaptureService.uploadInspirationThumbnails(
      session.userId,
      workspaceId,
      itemId,
      parsed
    );
  }

  @Patch('workspaces/:workspaceId/inspiration-items/:itemId/thumbnail/select')
  async selectInspirationThumbnail(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const parsed = parseBody(selectInspirationThumbnailInputSchema, body);
    return this.mediaCaptureService.selectInspirationThumbnail(
      session.userId,
      workspaceId,
      itemId,
      parsed.candidateIndex
    );
  }

  @Get('workspaces/:workspaceId/inspiration-items/:itemId/thumbnail')
  async getInspirationThumbnail(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('itemId') itemId: string,
    @Query('candidate') candidate: string | undefined,
    @Res() res: Response
  ) {
    const session = await this.authService.requireSession(request);
    const candidateIndex =
      candidate !== undefined && candidate !== ''
        ? Number.parseInt(candidate, 10)
        : undefined;
    await this.mediaCaptureService.streamInspirationThumbnail(
      session.userId,
      workspaceId,
      itemId,
      res,
      Number.isInteger(candidateIndex) ? candidateIndex : undefined
    );
  }

  @Post('content-source-monitors')
  async createContentSourceMonitor(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.createContentSourceMonitor(
      session.userId,
      parseBody(createContentSourceMonitorInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/content-source-monitors')
  async listContentSourceMonitors(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.listContentSourceMonitors(session.userId, workspaceId);
  }

  @Patch('workspaces/:workspaceId/content-source-monitors/:monitorId')
  async updateContentSourceMonitor(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('monitorId') monitorId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.updateContentSourceMonitor(
      session.userId,
      workspaceId,
      monitorId,
      parseBody(updateContentSourceMonitorInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/content-source-monitors/:monitorId/run')
  async runContentSourceMonitor(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('monitorId') monitorId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.runContentSourceMonitor(session.userId, workspaceId, monitorId);
  }

  @Post('recommendation-runs')
  async runRecommendation(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.runRecommendation(
      session.userId,
      parseBody(runRecommendationInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/recommendation-runs')
  async listRecommendationRuns(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.listRecommendationRuns(session.userId, workspaceId);
  }

  @Patch('workspaces/:workspaceId/recommendation-runs/:runId/archive')
  async archiveRecommendationRun(
    @Req() request: Request, @Param('workspaceId') workspaceId: string,
    @Param('runId') runId: string, @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const { archived } = parseBody(z.object({ archived: z.boolean() }).strict(), body);
    return this.recommendationService.archiveRecommendationRun(session.userId, workspaceId, runId, archived);
  }

  @Post('workspaces/:workspaceId/topic-candidates/:candidateId/inspiration')
  async saveCandidateInspiration(
    @Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('candidateId') candidateId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.saveCandidateInspiration(session.userId, workspaceId, candidateId);
  }

  @Get('workspaces/:workspaceId/topic-performance')
  async getTopicPerformance(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.getTopicPerformance(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/weekly-review')
  async getWeeklyReview(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.getWeeklyReview(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/distribution-performance')
  async getDistributionPerformance(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.getDistributionPerformance(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/distribution-experiments')
  async getDistributionExperiments(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.getDistributionExperiments(session.userId, workspaceId);
  }

  @Post('topics/from-candidate')
  async createTopicFromCandidate(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.createTopicFromCandidate(
      session.userId,
      parseBody(createTopicFromCandidateInputSchema, body)
    );
  }

  @Post('topics')
  async createTopic(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.createTopic(session.userId, parseBody(createTopicInputSchema, body));
  }

  @Post('workspaces/:workspaceId/topics/extract-draft')
  async extractTopicDraft(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.extractTopicDraft(
      session.userId,
      workspaceId,
      parseBody(extractTopicDraftInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/topics/:topicId/evaluate')
  async evaluateTopic(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('topicId') topicId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.evaluateTopic(
      session.userId,
      workspaceId,
      topicId,
      parseBody(evaluateTopicInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/topics')
  async listTopics(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.recommendationService.listTopics(session.userId, workspaceId);
  }
}
