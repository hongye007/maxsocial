import { z } from 'zod';
import { FileInterceptor } from '@nestjs/platform-express';
import { ProjectUploadGuard } from '../creator-projects/creator-file.controller.js';
import { Body, Controller, Get, Inject, Param, Patch, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  auditHistoryFiltersSchema,
  prepareManualHandoffInputSchema,
  saveExternalPublishDraftSchema,
  confirmExternalPublishDraftSchema,
  externalPublishUploadMaxBytes,
  recordManualHandoffInputSchema,
  clearNotificationEmailSuppressionInputSchema,
  createPublishMetricSnapshotInputSchema,
  createPublishJobInputSchema,
  createPublishPackageInputSchema,
  archivePublishPackageInputSchema,
  markNotificationsReadInputSchema,
  processNotificationDeliveriesInputSchema,
  recordNotificationDeliveryProviderEventInputSchema,
  retryPublishJobInputSchema,
  runPublishJobExternalDeliveryInputSchema,
  updateNotificationDeliveryProviderInputSchema,
  updateNotificationPreferenceInputSchema,
  updatePublishJobInputSchema,
  validateContentVariantsInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { PublishingService } from './publishing.service.js';
import { browserVisionDiagnoseInputSchema } from './browser-vision-diagnose.js';

@Controller()
export class PublishingController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(PublishingService) private readonly publishingService: PublishingService
  ) {}

  @Get('workspaces/:workspaceId/external-publish-draft')
  async getExternalDraft(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getExternalDraft(session.userId, workspaceId);
  }

  @Put('workspaces/:workspaceId/external-publish-draft')
  async saveExternalDraft(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.saveExternalDraft(session.userId, workspaceId, parseBody(saveExternalPublishDraftSchema, body));
  }

  @Post('workspaces/:workspaceId/external-publish-draft/assets')
  @UseGuards(ProjectUploadGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: externalPublishUploadMaxBytes, files: 1, fields: 1, fieldSize: 640 } }))
  async uploadExternalAsset(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown, @UploadedFile() file?: { originalname: string; buffer: Buffer }) {
    const session = await this.authService.requireSession(request);
    const { filename } = parseBody(z.object({ filename: z.string().max(160).optional() }).strict(), body);
    return this.publishingService.uploadExternalDraftAsset(session.userId, workspaceId, file ? {
      originalname: filename ?? file.originalname, buffer: file.buffer
    } : undefined);
  }

  @Get('workspaces/:workspaceId/external-publish-assets/:assetId')
  async externalAsset(@Req() request: Request, @Res({ passthrough: true }) response: Response, @Param('workspaceId') workspaceId: string, @Param('assetId') assetId: string) {
    const session = await this.authService.requireSession(request);
    const asset = await this.publishingService.getExternalAsset(session.userId, workspaceId, assetId);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(asset.stream, { type: asset.contentType, length: asset.byteSize, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(asset.filename)}` });
  }

  @Post('workspaces/:workspaceId/external-publish-draft/confirm')
  async confirmExternalDraft(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    const input = parseBody(confirmExternalPublishDraftSchema, body);
    return this.publishingService.confirmExternalDraft(session.userId, workspaceId, input.revision);
  }

  @Get('workspaces/:workspaceId/external-publish-packages')
  async listExternalPackages(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listExternalPackages(session.userId, workspaceId);
  }

  @Post('content-validations')
  async validateVariants(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.validateVariants(
      session.userId,
      parseBody(validateContentVariantsInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/content-projects/:projectId/review-readiness')
  async workReview(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string) {
    return this.publishingService.getWorkReview((await this.authService.requireSession(request)).userId, workspaceId, projectId);
  }

  @Post('publish-packages')
  async createPublishPackage(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.createPublishPackage(
      session.userId,
      parseBody(createPublishPackageInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/publish-packages')
  async listPublishPackages(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Query('includeArchived') includeArchived?: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listPublishPackages(session.userId, workspaceId, includeArchived === 'true');
  }

  @Get('workspaces/:workspaceId/publish-packages/:packageId')
  async getPublishPackage(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('packageId') packageId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getPublishPackage(session.userId, workspaceId, packageId);
  }

  @Post('workspaces/:workspaceId/publish-packages/:packageId/archive')
  async archivePublishPackage(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('packageId') packageId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.archivePublishPackage(
      session.userId,
      workspaceId,
      packageId,
      parseBody(archivePublishPackageInputSchema, { workspaceId, ...(body ?? {}) })
    );
  }

  @Post('workspaces/:workspaceId/publish-packages/:packageId/restore')
  async restorePublishPackage(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('packageId') packageId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.restorePublishPackage(session.userId, workspaceId, packageId);
  }

  @Post('workspaces/:workspaceId/publish-packages/:packageId/offline-exports')
  async exportOffline(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('packageId') packageId: string, @Body() body: unknown) {
    const input = parseBody(z.object({ requestKey: z.string().trim().min(1).max(160) }).strict(), body);
    return this.publishingService.createOfflineHandoff((await this.authService.requireSession(request)).userId, workspaceId, packageId, input.requestKey);
  }

  @Get('workspaces/:workspaceId/offline-exports/:exportId/content')
  async downloadOffline(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('exportId') exportId: string, @Res({ passthrough: true }) response: Response) {
    const { record, stream } = await this.publishingService.readOfflineHandoff((await this.authService.requireSession(request)).userId, workspaceId, exportId);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-SHA256', record.sha256);
    response.setHeader('X-Manifest-SHA256', record.manifestSha256);
    return new StreamableFile(stream, { type: 'application/x-tar', length: record.byteSize, disposition: `attachment; filename="${record.filename}"` });
  }

  @Get('workspaces/:workspaceId/publish-packages/:packageId/manual-handoff')
  async getManualHandoff(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('packageId') packageId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getManualHandoff(session.userId, workspaceId, packageId);
  }

  @Post('workspaces/:workspaceId/publish-packages/:packageId/manual-handoff')
  async prepareManualHandoff(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('packageId') packageId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.prepareManualHandoff(session.userId, workspaceId, packageId, parseBody(prepareManualHandoffInputSchema, body));
  }

  @Post('workspaces/:workspaceId/publish-jobs/:jobId/manual-handoff')
  async recordManualHandoff(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('jobId') jobId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.recordManualHandoff(session.userId, workspaceId, jobId, parseBody(recordManualHandoffInputSchema, body));
  }

  @Post('publish-jobs')
  async createPublishJob(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.createPublishJob(
      session.userId,
      parseBody(createPublishJobInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/publish-jobs')
  async listPublishJobs(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listPublishJobs(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/publish-metrics')
  async listPublishMetricSnapshots(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listPublishMetricSnapshots(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/publish-metrics/summary')
  async getPublishMetricsSummary(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getPublishMetricsSummary(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/publish-jobs/:jobId/metrics')
  async createPublishMetricSnapshot(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    const input = parseBody(createPublishMetricSnapshotInputSchema, body);
    return this.publishingService.createPublishMetricSnapshot(session.userId, workspaceId, jobId, input);
  }

  @Get('workspaces/:workspaceId/publishing-calendar')
  async getPublishingCalendar(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getPublishingCalendar(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/publishing-channel-health')
  async getPublishingChannelHealth(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getPublishingChannelHealth(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/publishing-adapter-checks')
  async listPublishingAdapterChecks(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listPublishingAdapterChecks(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/publishing-adapter-checks/run')
  async runPublishingAdapterChecks(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.runPublishingAdapterChecks(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/publishing-provider-preflights')
  async listPublishingProviderPreflights(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listPublishingProviderPreflights(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/publishing-real-delivery-readiness')
  async getPublishingRealDeliveryReadiness(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getPublishingRealDeliveryReadiness(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/publish-jobs/:jobId/provider-preflight/run')
  async runPublishJobProviderPreflight(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.runPublishJobProviderPreflight(session.userId, workspaceId, jobId);
  }

  @Post('workspaces/:workspaceId/publish-jobs/:jobId/external-delivery/run')
  async runPublishJobExternalDelivery(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.runPublishJobExternalDelivery(
      session.userId,
      workspaceId,
      jobId,
      parseBody(runPublishJobExternalDeliveryInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/publish-jobs/:jobId/diagnostics')
  async getPublishJobDiagnostics(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getPublishJobDiagnostics(session.userId, workspaceId, jobId);
  }

  @Patch('workspaces/:workspaceId/publish-jobs/:jobId')
  async updatePublishJob(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.updatePublishJob(
      session.userId,
      workspaceId,
      jobId,
      parseBody(updatePublishJobInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/publish-jobs/:jobId/retry')
  async retryPublishJob(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.retryPublishJob(
      session.userId,
      workspaceId,
      jobId,
      parseBody(retryPublishJobInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/notifications')
  async listNotifications(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listNotifications(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/notifications/unread-count')
  async getUnreadNotificationCount(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getUnreadNotificationCount(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/notifications/read')
  async markNotificationsRead(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.markNotificationsRead(
      session.userId,
      workspaceId,
      parseBody(markNotificationsReadInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/notification-preferences')
  async getNotificationPreferences(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getNotificationPreferences(session.userId, workspaceId);
  }

  @Patch('workspaces/:workspaceId/notification-preferences')
  async updateNotificationPreferences(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.updateNotificationPreferences(
      session.userId,
      workspaceId,
      parseBody(updateNotificationPreferenceInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/notification-preferences/email-suppression/clear')
  async clearNotificationEmailSuppression(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.clearNotificationEmailSuppression(
      session.userId,
      workspaceId,
      parseBody(clearNotificationEmailSuppressionInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/notification-preferences/routing-preview')
  async getNotificationRoutingPreview(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getNotificationRoutingPreview(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/notification-deliveries')
  async listNotificationDeliveryJobs(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listNotificationDeliveryJobs(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/notification-deliveries/:deliveryId/diagnostics')
  async getNotificationDeliveryDiagnostics(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('deliveryId') deliveryId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getNotificationDeliveryDiagnostics(session.userId, workspaceId, deliveryId);
  }

  @Post('workspaces/:workspaceId/notification-deliveries/:deliveryId/retry')
  async retryNotificationDelivery(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('deliveryId') deliveryId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.retryNotificationDelivery(session.userId, workspaceId, deliveryId);
  }

  @Post('workspaces/:workspaceId/notification-deliveries/:deliveryId/provider-events')
  async recordNotificationDeliveryProviderEvent(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('deliveryId') deliveryId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.recordNotificationDeliveryProviderEvent(
      session.userId,
      workspaceId,
      deliveryId,
      parseBody(recordNotificationDeliveryProviderEventInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/notification-delivery-providers')
  async listNotificationDeliveryProviders(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listNotificationDeliveryProviders(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/notification-delivery-readiness')
  async getNotificationDeliveryReadiness(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.getNotificationDeliveryReadiness(session.userId, workspaceId);
  }

  @Patch('workspaces/:workspaceId/notification-delivery-providers/:providerId')
  async updateNotificationDeliveryProvider(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('providerId') providerId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.updateNotificationDeliveryProvider(
      session.userId,
      workspaceId,
      providerId,
      parseBody(updateNotificationDeliveryProviderInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/notification-delivery-providers/:providerId/test')
  async testNotificationDeliveryProvider(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('providerId') providerId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.testNotificationDeliveryProvider(session.userId, workspaceId, providerId);
  }

  @Post('workspaces/:workspaceId/notification-deliveries/process')
  async processNotificationDeliveryJobs(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.processNotificationDeliveryJobs(
      session.userId,
      workspaceId,
      parseBody(processNotificationDeliveriesInputSchema, body ?? {})
    );
  }

  @Get('workspaces/:workspaceId/audit-history/options')
  async auditHistoryOptions(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.auditHistoryOptions(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/audit-history')
  async listAuditHistory(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const session = await this.authService.requireSession(request);
    const filters = parseBody(auditHistoryFiltersSchema, query);
    return this.publishingService.listAuditHistory(session.userId, workspaceId, filters);
  }

  @Post('workspaces/:workspaceId/publishing/browser-diagnose')
  async diagnoseBrowserSession(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.diagnoseBrowserSession(
      session.userId,
      workspaceId,
      parseBody(browserVisionDiagnoseInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/audit-events')
  async listAuditEvents(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Query('limit') limit?: string) {
    const session = await this.authService.requireSession(request);
    return this.publishingService.listAuditEvents(session.userId, workspaceId, limit ? Number(limit) : undefined);
  }
}
