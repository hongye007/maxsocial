import { WorkspaceAssistantController } from './creator-projects/workspace-assistant.controller.js';
import { ReferenceExtractionController } from './creator-projects/reference-extraction.controller.js';
import { TrendDigestService } from './recommendations/trend-digest.service.js';
import { ProductFeedbackController } from './system-settings/product-feedback.controller.js';
import { ProductFeedbackService } from './system-settings/product-feedback.service.js';
import { AdminUsersController } from './system-settings/admin-users.controller.js';
import { AdminUsersService } from './system-settings/admin-users.service.js';
import { StorageSettingsController } from "./system-settings/storage-settings.controller.js";
import { GpuSettingsController } from "./system-settings/gpu-settings.controller.js";
import { SearchSettingsController } from "./system-settings/search-settings.controller.js";
import { GpuLifecycleService } from "./system-settings/gpu-lifecycle.service.js";

import { CreationChannelsController } from './system-settings/creation-channels.controller.js';
import {ProjectLibraryService} from './creator-projects/project-library.service.js';
import {CreatorFileController} from './creator-projects/creator-file.controller.js';
import {CreatorReviewService} from './creator-projects/creator-review.service.js';
import {CreatorExecutionService} from './creator-projects/creator-execution.service.js';
import { CreatorProjectController } from './creator-projects/creator-project.controller.js';
import { CreationTemplateController } from './creator-projects/creation-template.controller.js';
import { CreationTemplateService } from './creator-projects/creation-template.service.js';
import { CharacterSwapController } from './creator-projects/character-swap.controller.js';
import { CharacterSwapService } from './creator-projects/character-swap.service.js';
import { CreatorVoicePreviewService } from './creator-projects/creator-voice-preview.service.js';
import { CreatorProjectService } from './creator-projects/creator-project.service.js';
import { SeriesPlanService } from './creator-projects/series-plan.service.js';
import { Module } from '@nestjs/common';

import { AiConsoleController } from './ai-console/ai-console.controller.js';
import { AiConsoleService } from './ai-console/ai-console.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { ChannelController } from './channels/channel.controller.js';
import { ChannelService } from './channels/channel.service.js';
import { ContentOperationsController } from './content-operations/content-operations.controller.js';
import { ContentOperationsService } from './content-operations/content-operations.service.js';
import { FeedbackService } from './feedback/feedback.service.js';
import { FeedbackController } from './feedback/feedback.controller.js';
import { RetrospectiveController } from './retrospective/retrospective.controller.js';
import { RetrospectiveService } from './retrospective/retrospective.service.js';
import { HealthController } from './health.controller.js';
import { SkillPackageController } from './local-runtime/skill-package.controller.js';
import { ProductionSkillController } from './local-runtime/production-skill.controller.js';
import { LocalRuntimeController } from './local-runtime/local-runtime.controller.js';
import { TaskLeaseReaper } from './local-runtime/task-lease-reaper.service.js';
import { LocalRuntimeService } from './local-runtime/local-runtime.service.js';
import { NotificationDeliveryService } from './notifications/notification-delivery.service.js';
import { ProductionQueueService } from './projects/production-queue.service.js';
import { ProductionQueueController } from './projects/production-queue.controller.js';
import { ProjectController } from './projects/project.controller.js';
import { ProjectService } from './projects/project.service.js';
import { PrismaService } from './prisma.service.js';
import { ProjectWorkspaceController } from './project-workspace/project-workspace.controller.js';
import { ProjectWorkspaceService } from './project-workspace/project-workspace.service.js';
import { PublishingController } from './publishing/publishing.controller.js';
import { PublishingService } from './publishing/publishing.service.js';
import { PublishCloudSyncController } from './publishing/publish-cloud-sync.controller.js';
import { PublishCloudSyncService } from './publishing/publish-cloud-sync.service.js';
import { CustomChannelsController } from './publishing/custom-channels.controller.js';
import { CustomChannelsService } from './publishing/custom-channels.service.js';
import { FacebookReelsController } from './publishing/facebook-reels.controller.js';
import { FacebookReelsService } from './publishing/facebook-reels.service.js';
import { YouTubePublishingController } from './publishing/youtube-publishing.controller.js';
import { YouTubePublishingService } from './publishing/youtube-publishing.service.js';
import { RecommendationController } from './recommendations/recommendation.controller.js';
import { GithubTrendingService } from './recommendations/github-trending.service.js';
import { MediaCaptureService } from './recommendations/media-capture.service.js';
import { MobileTelegramCaptureController } from './recommendations/mobile-telegram-capture.controller.js';
import { MobileTelegramCaptureService } from './recommendations/mobile-telegram-capture.service.js';
import { PlatformTrendingService } from './recommendations/platform-trending.service.js';
import { RecommendationService } from './recommendations/recommendation.service.js';
import { SocialTrendingService } from './recommendations/social-trending.service.js';
import { SkillController } from './skills/skill.controller.js';
import { SkillService } from './skills/skill.service.js';
import { SystemSettingsController } from './system-settings/system-settings.controller.js';
import { SystemSettingsService } from './system-settings/system-settings.service.js';
import { WorkspaceAccessService } from './workspaces/workspace-access.service.js';
import { WorkspaceController } from './workspaces/workspace.controller.js';
import { WorkspaceService } from './workspaces/workspace.service.js';

@Module({
  controllers: [
    WorkspaceAssistantController,
    ReferenceExtractionController,
    ProductFeedbackController,
    AdminUsersController,
    CreationChannelsController,
    StorageSettingsController,
    GpuSettingsController,
    SearchSettingsController,

    CreatorProjectController,
    CreationTemplateController,
    CharacterSwapController,
    CreatorFileController,
    AiConsoleController,
    AuthController,
    ChannelController,
    ContentOperationsController,
    FeedbackController,
    RetrospectiveController,
    HealthController,
    LocalRuntimeController,
    SkillPackageController,
    ProductionSkillController,
    ProductionQueueController,
    ProjectWorkspaceController,
    ProjectController,
    PublishingController,
    PublishCloudSyncController,
    CustomChannelsController,
    YouTubePublishingController,
    FacebookReelsController,
    RecommendationController,
    MobileTelegramCaptureController,
    SkillController,
    SystemSettingsController,
    WorkspaceController
  ],
  providers: [
    GpuLifecycleService,
    ProductFeedbackService,
    AdminUsersService,
    CreatorProjectService,
    SeriesPlanService,
    CreationTemplateService,
    CharacterSwapService,
    CreatorVoicePreviewService,
    CreatorReviewService,
    ProjectLibraryService,
    CreatorExecutionService,
    AiConsoleService,
    AuthService,
    ChannelService,
    ContentOperationsService,
    FeedbackService,
    RetrospectiveService,
    GithubTrendingService,
    LocalRuntimeService,
    TaskLeaseReaper,
    NotificationDeliveryService,
    ProductionQueueService,
    ProjectService,
    ProjectWorkspaceService,
    PrismaService,
    PublishingService,
    PublishCloudSyncService,
    CustomChannelsService,
    YouTubePublishingService,
    FacebookReelsService,
    RecommendationService,
    TrendDigestService,
    SocialTrendingService,
    PlatformTrendingService,
    MediaCaptureService,
    MobileTelegramCaptureService,
    SkillService,
    SystemSettingsService,
    WorkspaceAccessService,
    WorkspaceService
  ]
})
export class AppModule {}
