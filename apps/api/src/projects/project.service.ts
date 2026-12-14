import {requireCreatorLaunch} from '../creator-projects/creator-execution-policy.js';
import { workReviewSnapshot, packageSnapshotMatches } from '../publishing/work-review.js';
import { handoffItemsSchema } from '../publishing/manual-handoff.js';
import { preparedProjectCheckInputSchema } from '@maxsocial/shared';
import { requirePreparedProjectCheck } from './prepared-project-gate.js';
import { BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import { generateVariantsInputSchema, isWorkReleaseComplete, packagedPlatformsFromItems, requiredPublishPlatforms, productionRecipes, summarizeWorkRelease, deriveWorkLifecycle, type ReleaseTargetsInput, type WorkRevisionRequestInput } from '@maxsocial/shared';
import { requestWorkRevision, withdrawWorkRevision } from './work-finalization.js';
import type {
  ChannelPlatform,
  CreateContentProjectInput,
  CreateProjectMediaTaskInput,
  CreateWorkFromAgentInput,
  CreateWorkFromInspirationInput,
  GenerateVariantsInput,
  SaveContentVersionInput,
  UpdateContentVariantReviewInput
} from '@maxsocial/shared';

import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { managedArtifactPath } from './managed-artifacts.js';
import { expireTaskLeases, stableRequestDigest } from '../local-runtime/task-leases.js';
import { readEffectiveRuntimeCapabilities } from '../local-runtime/local-runtime.service.js';
import { productionTaskInput } from './production-task-input.js';
import { assessProductionRuntimes, productionProviders } from './production-preflight.js';
import { fileDependencyDigest } from '../creator-projects/creator-files.js';
import {
  contentVersionContentDigest,
  contentVersionDependencyDigest,
  createManagedPlatformDraft,
  type ManagedCreatorBrief
} from './creator-release-compat.js';
import { generateAiManagedPlatformCopy } from './ai-copy-generator.js';
import { isPackageFrozen, projectHasActiveRelease, releaseSafeProjectStatus } from '../publishing/release-freeze.js';

@Injectable()
export class ProjectService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService,
    @Inject(NotificationDeliveryService)
    private readonly notificationDelivery: NotificationDeliveryService
  ) {}

  async createProject(userId: string, input: CreateContentProjectInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);
    const stageUpdatedAt = new Date().toISOString();

    if (input.seriesId) {
      await this.requireContentSeries(input.workspaceId, input.seriesId);
    }

    const topic = await this.prisma.topic.findFirst({
      where: {
        id: input.topicId,
        workspaceId: input.workspaceId
      }
    });

    if (!topic) {
      throw new NotFoundException('Topic not found.');
    }

    const project = await this.prisma.contentProject.create({
      data: {
        workspaceId: input.workspaceId,
        topicId: topic.id,
        title: input.title?.trim() || topic.title,
        brief: input.brief?.trim(),
        status: 'planning',
        contentGoal: input.contentGoal,
        seriesId: input.seriesId,
        plannedFor: input.plannedFor ? new Date(input.plannedFor) : undefined,
        contentHypothesis: input.contentHypothesis?.trim(),
        currentStage: 'brief',
        stageMetadata: {
          source: 'topic',
          topicId: topic.id,
          stages: {
            brief: {
              status: input.brief?.trim() ? 'active' : 'pending',
              updatedAt: stageUpdatedAt
            }
          }
        }
      },
      include: projectInclude
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'content_project.created',
        entityType: 'ContentProject',
        entityId: project.id,
        metadata: { topicId: topic.id }
      }
    });

    return project;
  }

  async createWorkFromAgent(userId: string, input: CreateWorkFromAgentInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);
    const stageUpdatedAt = new Date().toISOString();

    if (input.seriesId) {
      await this.requireContentSeries(input.workspaceId, input.seriesId);
    }

    if (input.conversationId) {
      const conversation = await this.prisma.agentConversation.findFirst({
        where: {
          id: input.conversationId,
          workspaceId: input.workspaceId,
          status: 'active'
        },
        select: { id: true, agentId: true }
      });

      if (!conversation) {
        throw new NotFoundException('Agent conversation not found.');
      }

      if (conversation.agentId !== input.agentId) {
        throw new BadRequestException('Agent conversation does not belong to this agent.');
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const topic = await tx.topic.create({
        data: {
          workspaceId: input.workspaceId,
          title: input.title.trim(),
          angle: input.brief.trim().slice(0, 1200),
          category: input.category?.trim() || 'Agent',
          sourceType: 'codex_thread',
          sourceNote: `Created from agent ${input.agentId}${input.conversationId ? ` conversation ${input.conversationId}` : ''}.`,
          targetPlatforms: input.targetPlatforms,
          status: 'idea'
        }
      });

      const project = await tx.contentProject.create({
        data: {
          workspaceId: input.workspaceId,
          topicId: topic.id,
          title: input.title.trim(),
          brief: input.brief.trim(),
          status: 'planning',
          agentProfileId: input.agentId,
          agentMode: 'single_agent',
          contentGoal: input.contentGoal,
          seriesId: input.seriesId,
          plannedFor: input.plannedFor ? new Date(input.plannedFor) : undefined,
          contentHypothesis: input.contentHypothesis?.trim(),
          currentStage: 'brief',
          stageMetadata: {
            source: 'agent_conversation',
            agentId: input.agentId,
            conversationId: input.conversationId ?? null,
            targetPlatforms: input.targetPlatforms,
            stages: {
              brief: {
                status: 'active',
                updatedAt: stageUpdatedAt
              }
            }
          }
        },
        include: projectInclude
      });

      await tx.auditEvent.create({
        data: {
          workspaceId: input.workspaceId,
          actorUserId: userId,
          action: 'content_project.created_from_agent',
          entityType: 'ContentProject',
          entityId: project.id,
          metadata: {
            topicId: topic.id,
            agentId: input.agentId,
            conversationId: input.conversationId ?? null,
            targetPlatforms: input.targetPlatforms,
            initialStage: 'brief'
          }
        }
      });

      return { topic, project };
    });

    return {
      provider: 'agent_work_intake',
      stage: 'brief',
      agentId: input.agentId,
      conversationId: input.conversationId ?? null,
      topic: result.topic,
      project: result.project,
      nextActions: [
        'Open the work detail and confirm the brief.',
        'Generate platform variants or create media tasks from the approved script.',
        'Create a publish package after variants and assets are reviewed.'
      ]
    };
  }

  async createWorkFromInspiration(userId: string, input: CreateWorkFromInspirationInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);
    const stageUpdatedAt = new Date().toISOString();

    if (input.seriesId) {
      await this.requireContentSeries(input.workspaceId, input.seriesId);
    }

    const inspiration = await this.prisma.inspirationItem.findFirst({
      where: {
        id: input.inspirationItemId,
        workspaceId: input.workspaceId
      }
    });

    if (!inspiration) {
      throw new NotFoundException('Inspiration item not found.');
    }

    if (input.agentId) {
      const agent = await this.prisma.agentProfile.findFirst({
        where: {
          id: input.agentId,
          workspaceId: input.workspaceId,
          status: 'ready'
        },
        select: { id: true }
      });

      if (!agent) {
        throw new NotFoundException('Agent profile not found.');
      }
    }

    const title = input.title?.trim() || inspiration.title;
    const brief = input.brief?.trim() || createInspirationWorkBrief(inspiration);
    const targetPlatforms = input.targetPlatforms.length > 0
      ? input.targetPlatforms
      : inspiration.platform
        ? [inspiration.platform]
        : [];

    const result = await this.prisma.$transaction(async (tx) => {
      const topic = await tx.topic.create({
        data: {
          workspaceId: input.workspaceId,
          title,
          angle: brief.slice(0, 1200),
          category: inspiration.category?.trim() || inspiration.topic?.trim() || 'Trend Radar',
          sourceType: 'trend_radar',
          sourceUrl: inspiration.sourceUrl,
          sourceNote: createInspirationSourceNote(inspiration),
          targetPlatforms,
          status: 'idea'
        }
      });

      const project = await tx.contentProject.create({
        data: {
          workspaceId: input.workspaceId,
          topicId: topic.id,
          title,
          brief,
          status: 'planning',
          agentProfileId: input.agentId,
          agentMode: input.agentId ? 'single_agent' : null,
          contentGoal: input.contentGoal,
          seriesId: input.seriesId,
          plannedFor: input.plannedFor ? new Date(input.plannedFor) : undefined,
          contentHypothesis: input.contentHypothesis?.trim(),
          currentStage: 'brief',
          stageMetadata: {
            source: 'inspiration',
            inspirationItemId: inspiration.id,
            sourceType: inspiration.sourceType,
            sourceUrl: inspiration.sourceUrl,
            targetPlatforms,
            agentId: input.agentId ?? null,
            stages: {
              brief: {
                status: 'active',
                updatedAt: stageUpdatedAt
              }
            }
          }
        },
        include: projectInclude
      });

      await tx.auditEvent.create({
        data: {
          workspaceId: input.workspaceId,
          actorUserId: userId,
          action: 'content_project.created_from_inspiration',
          entityType: 'ContentProject',
          entityId: project.id,
          metadata: {
            inspirationItemId: inspiration.id,
            topicId: topic.id,
            sourceType: inspiration.sourceType,
            sourceUrlConfigured: Boolean(inspiration.sourceUrl),
            agentId: input.agentId ?? null,
            targetPlatforms,
            initialStage: 'brief'
          }
        }
      });

      return { topic, project };
    });

    return {
      provider: 'inspiration_work_intake',
      stage: 'brief',
      inspirationItem: inspiration,
      topic: result.topic,
      project: result.project,
      nextActions: [
        'Confirm the brief and target platforms.',
        'Continue with an agent or generate platform variants.',
        'Run a media production recipe after the script is ready.'
      ]
    };
  }

  async listProjects(userId: string, workspaceId: string, includeArchived = false) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const projects = await this.prisma.contentProject.findMany({
      where: {
        workspaceId,
        OR:[{agentMode:null},{agentMode:{not:'workspace_utility'}}],
        ...(includeArchived ? {} : { status: { not: 'archived' } })
      },
      include: projectInclude,
      orderBy: { createdAt: 'desc' },
      take: 50
    });
    // Derived release summary across all packages, so the list can show 发布中 / 已发布 without stored state.
    const packages = projects.length ? await this.prisma.publishPackage.findMany({
      where: { workspaceId, projectId: { in: projects.map((project) => project.id) }, status: { not: 'archived' } },
      select: { projectId: true, packageItems: true, jobs: { select: { platform: true, status: true, provider: true, releaseUrl: true, createdAt: true } } }
    }) : [];
    return projects.map((project) => {
      const own = packages.filter((pkg) => pkg.projectId === project.id);
      const release = summarizeWorkRelease({
        packagedPlatforms: own.flatMap((pkg) => packagedPlatformsFromItems(pkg.packageItems)),
        jobs: own.flatMap((pkg) => pkg.jobs)
      });
      return { ...project, release, lifecycle: deriveWorkLifecycle(project, release) };
    });
  }

  /** 发布中心「添加平台」: only creates platform copy for new targets; never touches the creative lifecycle. */
  async addReleaseTargets(userId: string, workspaceId: string, projectId: string, input: ReleaseTargetsInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const project = await this.prisma.contentProject.findFirst({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, include: { variants: { select: { platform: true } } } });
    if (!project) throw new NotFoundException('Content project not found.');
    const inRelease = await projectHasActiveRelease(this.prisma, workspaceId, projectId);
    if (!inRelease) throw new ConflictException({ code: 'WORK_NOT_FINALIZED', message: '作品尚未定稿，请先在作品创作中确认成片。' });
    const existing = new Set(project.variants.map((variant) => variant.platform));
    const platforms = [...new Set(input.platforms)].filter((platform) => !existing.has(platform));
    if (platforms.length) await this.generateVariants(userId, { workspaceId, projectId, platforms });
    await this.prisma.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'release_target.added', entityType: 'ContentProject', entityId: projectId, metadata: { requested: input.platforms, created: platforms } } });
    return this.prisma.contentProject.findUniqueOrThrow({ where: { id: projectId }, include: projectInclude });
  }

  async requestRevision(userId: string, workspaceId: string, projectId: string, input: WorkRevisionRequestInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const result = await this.prisma.$transaction((tx) => requestWorkRevision(tx, { workspaceId, projectId, userId, note: input.note, platform: input.platform ?? null }));
    await this.createNotification({ workspaceId, userId, type: 'work.revision_requested', title: '发布中心要求修改成片', body: input.note, entityType: 'ContentProject', entityId: projectId, metadata: { platform: input.platform ?? null, fromVersion: result.fromVersion } });
    return result;
  }

  async withdrawRevision(userId: string, workspaceId: string, projectId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.prisma.$transaction((tx) => withdrawWorkRevision(tx, { workspaceId, projectId, userId }));
  }

  async archiveProject(userId: string, workspaceId: string, projectId: string, input: { reason?: string }) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const archived = await this.prisma.$transaction(async tx => {
      // Serialize with managed creator actions before checking active work.
      const lock = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId }, data: { updatedAt: new Date() } });
      if (!lock.count) throw new NotFoundException('Content project not found.');
      const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId } });
      if (project.status === 'archived') throw new BadRequestException('Content project is already archived.');

      const activeTask = await tx.agentTask.findFirst({
        where: { workspaceId, projectId, status: { in: ['pending', 'claimed', 'running', 'cancel_requested'] } },
        select: { id: true }
      });
      if (activeTask) throw new BadRequestException('请先完成或取消正在运行的制作任务，再归档项目。');
      const activeJob = await tx.publishJob.findFirst({
        where: { workspaceId, status: { in: ['scheduled', 'publishing'] }, publishPackage: { projectId } },
        select: { id: true }
      });
      if (activeJob) throw new BadRequestException('请先取消排程或正在执行的发布任务，再归档项目。');

      const reason = input.reason?.trim() || null;
      const result = await tx.contentProject.update({
        where: { id: projectId },
        data: { status: 'archived', archivedAt: new Date(), archiveReason: reason,
          archivePreviousStatus: project.status, generation: { increment: 1 } },
        include: projectInclude
      });
      await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'content_project.archived', entityType: 'ContentProject',
        entityId: projectId, metadata: { reason, previousStatus: project.status }
      } });
      return result;
    });
    await this.createNotification({
      workspaceId,
      userId,
      type: 'content_project.archived',
      title: '作品已归档',
      body: `${archived.title} 已移入归档，可随时恢复。`,
      entityType: 'ContentProject',
      entityId: projectId
    });

    return archived;
  }

  async restoreProject(userId: string, workspaceId: string, projectId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const restored = await this.prisma.$transaction(async tx => {
      const lock = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId }, data: { updatedAt: new Date() } });
      if (!lock.count) throw new NotFoundException('Content project not found.');
      const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId } });
      if (project.status !== 'archived') throw new BadRequestException('Only archived content projects can be restored.');
      const restoredStatus = isRestorableProjectStatus(project.archivePreviousStatus)
        ? project.archivePreviousStatus : 'approved';
      const result = await tx.contentProject.update({
        where: { id: projectId },
        data: { status: restoredStatus, archivedAt: null, archiveReason: null, archivePreviousStatus: null,
          generation: { increment: 1 } },
        include: projectInclude
      });
      await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'content_project.restored', entityType: 'ContentProject',
        entityId: projectId, metadata: { restoredStatus }
      } });
      return result;
    });
    await this.createNotification({
      workspaceId,
      userId,
      type: 'content_project.restored',
      title: '作品已恢复',
      body: `${restored.title} 已恢复到作品列表。`,
      entityType: 'ContentProject',
      entityId: projectId
    });

    return restored;
  }

  async renameProject(userId: string, workspaceId: string, projectId: string, input: { title: string }) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const title = input.title.trim();
    return this.prisma.$transaction(async tx => {
      const lock = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId }, data: { updatedAt: new Date() } });
      if (!lock.count) throw new NotFoundException('Content project not found.');
      const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId }, include: projectInclude });
      if (project.title === title) return project;
      const result = await tx.contentProject.update({
        where: { id: projectId },
        data: { title, generation: { increment: 1 } },
        include: projectInclude
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'content_project.renamed',
          entityType: 'ContentProject',
          entityId: projectId,
          metadata: { previousTitle: project.title, title }
        }
      });
      return result;
    });
  }

  async listAiTaskRuns(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.aiTaskRun.findMany({
      where: { workspaceId },
      include: aiTaskRunInclude,
      orderBy: { createdAt: 'desc' },
      take: 30
    });
  }

  async getAiTaskRunDiagnostics(userId: string, workspaceId: string, runId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const run = await this.prisma.aiTaskRun.findFirst({
      where: { id: runId, workspaceId },
      include: aiTaskRunInclude
    });

    if (!run) {
      throw new NotFoundException('AI task run not found.');
    }

    const [runAuditEvents, projectAuditEvents] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where: {
          workspaceId,
          entityType: 'AITaskRun',
          entityId: run.id
        },
        orderBy: { createdAt: 'desc' },
        take: 20
      }),
      run.projectId
        ? this.prisma.auditEvent.findMany({
            where: {
              workspaceId,
              entityType: 'ContentProject',
              entityId: run.projectId
            },
            orderBy: { createdAt: 'desc' },
            take: 10
          })
        : Promise.resolve([])
    ]);

    return {
      provider: 'ai_task_run_diagnostics',
      run,
      checks: createAiTaskRunDiagnosticChecks(run),
      recommendedActions: createAiTaskRunRecommendations(run),
      timeline: {
        auditEvents: [...runAuditEvents, ...projectAuditEvents].slice(0, 20)
      }
    };
  }

  async retryAiTaskRun(userId: string, workspaceId: string, runId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const originalRun = await this.prisma.aiTaskRun.findFirst({
      where: { id: runId, workspaceId },
      include: aiTaskRunInclude
    });

    if (!originalRun) {
      throw new NotFoundException('AI task run not found.');
    }

    if (originalRun.status !== 'failed') {
      throw new BadRequestException('Only failed AI task runs can be retried.');
    }

    if (originalRun.capability !== 'variant_generation') {
      throw new BadRequestException('Only variant generation task runs can be retried.');
    }

    const retryInput = createRetryGenerateVariantsInput(originalRun, workspaceId);
    const requestedAt = new Date();
    const project = await this.generateVariants(userId, retryInput);
    const retryRun = await this.prisma.aiTaskRun.findFirst({
      where: {
        workspaceId,
        projectId: retryInput.projectId,
        capability: 'variant_generation',
        createdAt: { gte: requestedAt }
      },
      include: aiTaskRunInclude,
      orderBy: { createdAt: 'desc' }
    });

    if (!retryRun) {
      throw new BadRequestException('AI task run retry did not create a retry run.');
    }

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'ai_task_run.retry_created',
        entityType: 'AITaskRun',
        entityId: retryRun.id,
        metadata: {
          originalRunId: originalRun.id,
          originalProviderId: originalRun.providerId,
          retryProviderId: retryRun.providerId,
          projectId: retryInput.projectId,
          platforms: retryInput.platforms,
          retryStatus: retryRun.status
        }
      }
    });

    return {
      provider: 'ai_task_run_retry',
      originalRun,
      retryRun,
      project
    };
  }

  async getProject(userId: string, workspaceId: string, projectId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return this.requireProject(workspaceId, projectId);
  }

  async getWorkDetail(userId: string, workspaceId: string, projectId: string) {
    const membership = await this.workspaceAccess.requireMembership(userId, workspaceId);
    await expireTaskLeases(this.prisma, workspaceId);
    const project = await this.requireProject(workspaceId, projectId);

    const [agentTasks, publishPackages, agentAuditEvents] = await Promise.all([
      this.prisma.agentTask.findMany({
        where: { workspaceId, projectId: project.id, kind: { not: 'project_copilot' } },
        include: {
          artifacts: { orderBy: { createdAt: 'desc' } },
          events: { orderBy: { createdAt: 'desc' }, take: 5 },
          runs: { orderBy: { startedAt: 'desc' } }
        },
        orderBy: { createdAt: 'desc' },
        take: 20
      }),
      this.prisma.publishPackage.findMany({
        where: { workspaceId, projectId: project.id },
        include: {
          jobs: {
            include: { channel: true },
            orderBy: { createdAt: 'desc' }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: 10
      }),
      this.prisma.auditEvent.findMany({
        where: {
          workspaceId,
          entityType: 'ContentProject',
          entityId: project.id,
          action: { in: ['content_project.created_from_agent', 'content_project.media_task_created'] }
        },
        orderBy: { createdAt: 'desc' },
        take: 10
      })
    ]);

    const view = createWorkDetailView(project, {
      agentTasks,
      agentAuditEvents,
      publishPackages
    });
    return { ...view, readiness: { ...view.readiness, canReviewAssets: ['owner', 'admin', 'editor', 'operator'].includes(membership.role) } };
  }

  async generateVariants(userId: string, input: GenerateVariantsInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);
    const project = await this.requireProject(input.workspaceId, input.projectId);
    if (project.headRevisionId) return this.generateManagedVariants(userId, input);

    const route = await this.resolveProviderRoute(input.workspaceId, 'variant_generation');
    const provider = route.provider;
    const prompt = await this.ensureVariantPrompt(input.workspaceId);
    const model = route.model;
    await this.requireAiUsageWithinLimits(input.workspaceId, provider);

    const run = await this.prisma.aiTaskRun.create({
      data: {
        workspaceId: input.workspaceId,
        projectId: project.id,
        providerId: provider.id,
        promptTemplateId: prompt.id,
        capability: 'variant_generation',
        model,
        status: 'running',
        input: input as unknown as Prisma.InputJsonObject,
        startedAt: new Date()
      }
    });

    let drafts: Array<{ platform: ChannelPlatform; title: string; body: string }>;
    try {
      drafts = await this.createVariantDrafts({
        input,
        model,
        project,
        provider,
        runId: run.id
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'AI provider invocation failed.';
      await this.prisma.auditEvent.create({
        data: {
          workspaceId: input.workspaceId,
          actorUserId: userId,
          action: 'ai_task_run.failed',
          entityType: 'AITaskRun',
          entityId: run.id,
          metadata: {
            projectId: project.id,
            providerId: provider.id,
            providerType: provider.type,
            model,
            capability: run.capability,
            failureReason: message
          }
        }
      });

      throw caught;
    }

    const variants = await this.prisma.$transaction(async (tx) => {
      const inRelease = await projectHasActiveRelease(tx, input.workspaceId, project.id);
      if (!inRelease) {
        await tx.contentProject.update({
          where: { id: project.id },
          data: { status: 'generating' }
        });
      }

      const created = [];
      for (const platform of input.platforms) {
        const draft = drafts.find((item) => item.platform === platform) ??
          createPlatformDraft(platform, project.title, project.topic.title, project.topic.angle);
        const variant = await tx.contentVariant.create({
          data: {
            workspaceId: input.workspaceId,
            projectId: project.id,
            platform,
            title: draft.title,
            body: draft.body,
            status: 'draft',
            versions: {
              create: {
                title: draft.title,
                body: draft.body,
                editorNote: 'Generated by deterministic MVP provider.'
              }
            }
          },
          include: { versions: true }
        });

        const firstVersion = variant.versions[0];
        created.push(
          await tx.contentVariant.update({
            where: { id: variant.id },
            data: { currentVersionId: firstVersion?.id },
            include: { versions: true }
          })
        );
      }

      const completedRun = await tx.aiTaskRun.update({
        where: { id: run.id },
        data: {
          status: 'completed',
          output: { variantIds: created.map((variant) => variant.id) },
          cost: estimateAiRunCost(model, created.length),
          completedAt: new Date()
        }
      });

      await tx.aiCostLedgerEntry.create({
        data: {
          workspaceId: input.workspaceId,
          taskRunId: completedRun.id,
          providerId: provider.id,
          capability: completedRun.capability,
          model: completedRun.model,
          amount: completedRun.cost ?? new Prisma.Decimal(0),
          currency: 'USD',
          unit: 'variant',
          quantity: created.length,
          source: 'task_run',
          metadata: {
            projectId: project.id,
            routeId: route.id,
            variantIds: created.map((variant) => variant.id)
          }
        }
      });

      await tx.contentProject.update({
        where: { id: project.id },
        data: inRelease
          ? {
              // Adding a platform to a work already in release must not send it back to the script stage.
              stageMetadata: mergeWorkStageMetadata(project.stageMetadata, {
                stage: normalizeWorkStage(project.currentStage) ?? 'release',
                variantCount: created.length,
                aiTaskRunId: completedRun.id
              }) as Prisma.InputJsonValue
            }
          : {
          status: 'editing',
          currentStage: 'script',
          stageMetadata: mergeWorkStageMetadata(project.stageMetadata, {
            stage: 'script',
            variantCount: created.length,
            aiTaskRunId: completedRun.id
          }) as Prisma.InputJsonValue
        }
      });

      return created;
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'content_variants.generated',
        entityType: 'ContentProject',
        entityId: project.id,
        metadata: {
          platforms: input.platforms,
          variantCount: variants.length,
          aiTaskRunId: run.id,
          providerRouteId: route.id,
          providerId: provider.id,
          model
        }
      }
    });

    return this.requireProject(input.workspaceId, project.id);
  }

  private async generateManagedVariants(userId: string, input: GenerateVariantsInput) {
    // Pre-fetch project context and invoke AI visual/LLM copy generation outside DB transaction
    const preProject = await this.prisma.contentProject.findFirst({
      where: {
        id: input.projectId,
        workspaceId: input.workspaceId,
        status: { not: 'archived' },
        headRevisionId: { not: null }
      },
      include: {
        confirmedRevision: true,
        variants: { include: { versions: true }, orderBy: { createdAt: 'asc' } },
        assets: { orderBy: { createdAt: 'desc' } }
      }
    });
    const aiDrafts = new Map<ChannelPlatform, { title: string; body: string; model: string }>();
    if (preProject?.confirmedRevisionId && preProject.headRevisionId === preProject.confirmedRevisionId && preProject.confirmedRevision) {
      const preBrief = preProject.confirmedRevision.brief as ManagedCreatorBrief;
      await Promise.all(
        input.platforms.map(async (platform) => {
          const existing = preProject.variants.find((v) => v.platform === platform);
          const prevTitles = existing?.versions.map((ver) => ver.title).filter(Boolean) ?? [];
          const ai = await generateAiManagedPlatformCopy({
            db: this.prisma,
            workspaceId: input.workspaceId,
            projectId: preProject.id,
            projectTitle: preProject.title,
            brief: preBrief,
            platform,
            previousTitles: prevTitles,
            assets: preProject.assets
          }).catch(() => null);
          if (ai) aiDrafts.set(platform, ai);
        })
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.contentProject.updateMany({
        where: {
          id: input.projectId,
          workspaceId: input.workspaceId,
          status: { not: 'archived' },
          headRevisionId: { not: null }
        },
        data: { updatedAt: new Date() }
      });
      if (!locked.count) throw new NotFoundException('Active creator project not found.');
      const project = await tx.contentProject.findFirst({
        where: { id: input.projectId, workspaceId: input.workspaceId },
        include: { confirmedRevision: true, variants: { include: { versions: true }, orderBy: { createdAt: 'asc' } } }
      });
      if (!project?.confirmedRevisionId || project.headRevisionId !== project.confirmedRevisionId || !project.confirmedRevision) {
        throw new ConflictException('Confirm the current Brief before preparing platform copy.');
      }
      const brief = project.confirmedRevision.brief as ManagedCreatorBrief;
      const allowed = new Set<ChannelPlatform>([
        ...brief.platforms,
        ...project.variants.map((variant) => variant.platform)
      ]);
      const unsupported = input.platforms.filter((platform) => !allowed.has(platform));
      if (unsupported.length) throw new BadRequestException(`Platforms are outside the confirmed Brief: ${unsupported.join(', ')}.`);

      const variants = [];
      for (const platform of input.platforms) {
        const existing = project.variants.find((variant) => variant.platform === platform && variant.currentVersionId);
        const aiDraft = aiDrafts.get(platform);
        const draft = aiDraft ?? createManagedPlatformDraft(brief, platform, undefined, existing ? existing.versions.length : 0);
        const editorNote = aiDraft
          ? `AI regenerated copy (${aiDraft.model}) for ${platform}.`
          : `Regenerated draft from confirmed revision ${project.confirmedRevisionId}.`;
        if (existing) {
          const currentVersion = existing.versions.find((v) => v.id === existing.currentVersionId);
          if (currentVersion && currentVersion.title === draft.title && currentVersion.body === draft.body) {
            variants.push(existing);
            continue;
          }
          const newVersion = await tx.contentVersion.create({
            data: {
              variantId: existing.id,
              title: draft.title,
              body: draft.body,
              editorNote
            }
          });
          const updatedVariant = await tx.contentVariant.update({
            where: { id: existing.id },
            data: { title: draft.title, body: draft.body, currentVersionId: newVersion.id },
            include: { versions: true }
          });
          await this.syncVariantToPublishPackages(tx, input.workspaceId, project.id, platform, existing.id, newVersion.id, draft.title, draft.body);
          variants.push(updatedVariant);
          continue;
        }
        const created = await tx.contentVariant.create({
          data: {
            workspaceId: input.workspaceId,
            projectId: project.id,
            platform,
            title: draft.title,
            body: draft.body,
            status: 'draft',
            versions: { create: { title: draft.title, body: draft.body, editorNote } }
          },
          include: { versions: true }
        });
        const firstVersion = created.versions[0];
        if (!firstVersion) throw new ConflictException('Managed platform draft did not create a version.');
        const updatedCreated = await tx.contentVariant.update({
          where: { id: created.id },
          data: { currentVersionId: firstVersion.id },
          include: { versions: true }
        });
        await this.syncVariantToPublishPackages(tx, input.workspaceId, project.id, platform, created.id, firstVersion.id, draft.title, draft.body);
        variants.push(updatedCreated);
      }
      if (!(await projectHasActiveRelease(tx, input.workspaceId, project.id))) {
        await tx.contentProject.update({ where: { id: project.id }, data: { status: 'editing', currentStage: 'script' } });
      }
      await tx.auditEvent.create({
        data: {
          workspaceId: input.workspaceId,
          actorUserId: userId,
          action: 'creator_project.platform_drafts_prepared',
          entityType: 'ContentProject',
          entityId: project.id,
          metadata: {
            contentRevisionId: project.confirmedRevisionId,
            platforms: input.platforms,
            variantIds: variants.map((variant) => variant.id),
            generationMode: 'deterministic_no_model'
          }
        }
      });
      return tx.contentProject.findUniqueOrThrow({ where: { id: project.id }, include: projectInclude });
    });
  }

  async getProductionPreflight(userId: string, workspaceId: string, projectId: string) {
    const membership = await this.workspaceAccess.requireMembership(userId, workspaceId);
    await expireTaskLeases(this.prisma, workspaceId);
    const project = await this.requireProject(workspaceId, projectId);
    const [runtimes, activeTask] = await Promise.all([
      this.prisma.agentRuntime.findMany({ where: { workspaceId } }),
      this.prisma.agentTask.findFirst({
        where: { workspaceId, projectId, kind: { in: ['voiceover', 'render', 'media_pipeline', 'prepared_project_check'] }, status: { in: ['pending', 'claimed', 'running', 'cancel_requested'] } },
        select: { id: true }, orderBy: { createdAt: 'desc' }
      })
    ]);
    const canStart = ['owner', 'admin', 'editor', 'operator'].includes(membership.role);
    return {
      preparationChecks: await this.prisma.agentTask.findMany({ where: { workspaceId, projectId, kind: 'prepared_project_check' }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, input: true, result: true, status: true, runtimeId: true, completedAt: true, failureReason: true } }),
      recipes: productionRecipes.map((recipe) => ({ ...recipe, ready: canStart && project.status !== 'archived' && !activeTask && assessProductionRuntimes(runtimes.filter((runtime) => readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('recipe_github_trending_v1') && readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('prepared_project_check')), 'render').ready })), projectId, checkedAt: new Date().toISOString(), canStart,
      archived: project.status === 'archived', activeTaskId: activeTask?.id ?? null,
      actions: (Object.keys(productionProviders) as CreateProjectMediaTaskInput['kind'][]).map((kind) => {
        const assessment = assessProductionRuntimes(runtimes, kind);
        return { kind, ...assessment, ready: assessment.ready && canStart && project.status !== 'archived' && !activeTask };
      })
    };
  }

  async checkPreparedProject(userId: string, workspaceId: string, projectId: string, input: ReturnType<typeof preparedProjectCheckInputSchema.parse>) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new NotFoundException('Active work not found.');
      const previous = await tx.agentTask.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey: input.requestKey } } });
      if (previous) {
        if (previous.projectId !== projectId || previous.kind !== 'prepared_project_check' || (previous.input as Record<string, unknown>).preparedProjectDirectory !== input.preparedProjectDirectory) throw new ConflictException('Preparation request key reused with different input.');
        return previous;
      }
      const runtimes = await tx.agentRuntime.findMany({ where: { workspaceId } });
      if (!assessProductionRuntimes(runtimes.filter((r) => readEffectiveRuntimeCapabilities(r.capabilities, r.providerManifest).includes('prepared_project_check')), 'render').ready) throw new ConflictException('An online preparation-capable Runtime is required.');
      const active = await tx.agentTask.findFirst({ where: { workspaceId, projectId, status: { in: ['pending', 'claimed', 'running', 'cancel_requested'] }, kind: { in: ['prepared_project_check', 'render', 'voiceover', 'media_pipeline'] } } });
      if (active) throw new ConflictException('Wait for the active work task before checking preparation.');
      const task = await tx.agentTask.create({ data: { workspaceId, projectId, kind: 'prepared_project_check', requestKey: input.requestKey, input: { source: 'prepared-project-preflight', preferredProviderId: 'hyperframes', preparedProjectDirectory: input.preparedProjectDirectory } } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'content_project.preparation_requested', entityType: 'AgentTask', entityId: task.id, metadata: { projectId } } });
      return task;
    });
  }

  async createProjectMediaTask(userId: string, input: CreateProjectMediaTaskInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);
    if (input.agentId && !await this.prisma.agentProfile.findFirst({ where: { id: input.agentId, workspaceId: input.workspaceId } })) {
      throw new NotFoundException('Agent not found in this workspace.');
    }
    const requestDigest = stableRequestDigest(input);
    if (input.requestKey) {
      const previous = await this.prisma.agentTask.findUnique({ where: { workspaceId_requestKey: { workspaceId: input.workspaceId, requestKey: input.requestKey } }, include: { artifacts: true, events: true, runs: true } });
      if (previous) {
        if (previous.projectId !== input.projectId || previous.kind !== input.kind || ((previous.input as Record<string, unknown>).requestDigest && (previous.input as Record<string, unknown>).requestDigest !== requestDigest)) throw new ConflictException('Production request key reused with different input.');
        return { provider: 'content_project_media_task', projectId: input.projectId, stage: mediaStageForTaskKind(input.kind), task: previous, nextActions: [] };
      }
    }
    const preflight = await this.getProductionPreflight(userId, input.workspaceId, input.projectId);
    if ((input.recipe && !preflight.recipes.find((recipe) => recipe.id === input.recipe?.id && recipe.version === input.recipe?.version)?.ready) || !preflight.actions.find((action) => action.kind === input.kind)?.ready) {
      if (input.requestKey) {
        const replay = await this.prisma.agentTask.findUnique({ where: { workspaceId_requestKey: { workspaceId: input.workspaceId, requestKey: input.requestKey } }, include: { artifacts: true, events: true, runs: true } });
        if (replay) {
          if ((replay.input as Record<string, unknown>).requestDigest !== requestDigest) throw new ConflictException('Production request key reused with different input.');
          return { provider: 'content_project_media_task', projectId: input.projectId, stage: mediaStageForTaskKind(input.kind), task: replay, nextActions: [] };
        }
      }
      throw new ConflictException({ message: 'Production is blocked. Refresh Runtime preflight and resolve its blockers.', preflight });
    }
    if (input.recipe && input.kind !== 'render') throw new BadRequestException('This recipe requires render tasks.');
    const compositionPath = typeof input.settings?.compositionPath === 'string' ? input.settings.compositionPath.trim() : null;
    if (input.kind === 'render' && !input.recipe && !compositionPath) {
      throw new BadRequestException('A Runtime-local composition path is required for rendering.');
    }
    const providerPreference = productionProviders[input.kind];
    const taskStage = mediaStageForTaskKind(input.kind);
    const workStage = workStageForMediaTaskKind(input.kind);
    const task = await this.prisma.$transaction(async (tx) => {
      // Updating the project locks its row, serializing concurrent starts for the same work.
      const locked = await tx.contentProject.updateMany({
        where: { id: input.projectId, workspaceId: input.workspaceId, status: { not: 'archived' } },
        data: { updatedAt: new Date() }
      });
      if (!locked.count) throw new ConflictException('Archived work cannot start production.');
      const project = await tx.contentProject.findUniqueOrThrow({ where: { id: input.projectId }, include: { topic: true } });
      if (input.requestKey) {
        const previous = await tx.agentTask.findUnique({ where: { workspaceId_requestKey: { workspaceId: input.workspaceId, requestKey: input.requestKey } }, include: { artifacts: true, events: true, runs: true } });
        if (previous) { if ((previous.input as Record<string, unknown>).requestDigest !== requestDigest) throw new ConflictException('Production request key reused with different input.'); return previous; }
      }
      const activeTask = await tx.agentTask.findFirst({
        where: { workspaceId: input.workspaceId, projectId: project.id, kind: { in: ['voiceover', 'render', 'media_pipeline', 'prepared_project_check'] }, status: { in: ['pending', 'claimed', 'running', 'cancel_requested'] } }
      });
      if (activeTask) throw new ConflictException('This work already has an active production task.');
      const binding = await requireCreatorLaunch(tx,project,input.contractV2,userId,input.recipe?.preflightTaskId);
      const preparation = input.recipe ? await requirePreparedProjectCheck(tx, input.workspaceId, project.id, input.recipe.preparedProjectDirectory, input.recipe.preflightTaskId) : null;
      const superseded = await tx.agentTask.findFirst({ where: { workspaceId: input.workspaceId, projectId: project.id, kind: input.kind }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } });
      const created = await tx.agentTask.create({
        data: {
          workspaceId: input.workspaceId, projectId: project.id, kind: input.kind, requestKey: input.requestKey, ...(binding ?? {}),
          input: { ...productionTaskInput(project, input, requestDigest), ...(superseded ? { supersedesTaskId: superseded.id } : {}), ...(preparation ? { preparation } : {}) } as Prisma.InputJsonObject
        },
        include: { artifacts: { orderBy: { createdAt: 'desc' } }, events: { orderBy: { createdAt: 'desc' }, take: 5 }, runs: { orderBy: { startedAt: 'desc' } } }
      });
      await tx.contentProject.update({
        where: { id: project.id },
        data: { ...(binding ? {generation:{increment:1}} : {}), currentStage: workStage, stageMetadata: mergeWorkStageMetadata(project.stageMetadata, {
          stage: workStage, taskId: created.id, kind: input.kind,
          agentId: input.agentId ?? project.agentProfileId ?? null, expectedOutput: input.output
        }) as Prisma.InputJsonValue }
      });
      await tx.auditEvent.create({ data: {
        workspaceId: input.workspaceId, actorUserId: userId, action: 'content_project.media_task_created',
        entityType: 'ContentProject', entityId: project.id,
        metadata: { taskId: created.id, kind: input.kind, preferredProviderId: providerPreference, expectedOutput: input.output, previousStage: project.currentStage, currentStage: workStage }
      } });
      return created;
    });
    return { provider: 'content_project_media_task', projectId: input.projectId, stage: taskStage, task,
      nextActions: ['Keep the Runtime online and review task events and artifacts in this work.'] };
  }

  async reviewAsset(userId: string, workspaceId: string, projectId: string, assetId: string, input: { status: 'approved' | 'rejected'; note: string; expectedTaskId?: string | null }) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const managedProject=await this.requireProject(workspaceId, projectId);
    if(managedProject.headRevisionId)throw new ConflictException('Use exact FileVersion review in the creator workspace.');
    return this.prisma.$transaction(async (tx) => {
      const projectLock = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
      if (!projectLock.count) throw new ConflictException('Restore the work before reviewing media.');
      if (input.expectedTaskId !== undefined) {
        const latest = await tx.agentTask.findFirst({ where: { workspaceId, projectId, kind: { in: ['render', 'voiceover', 'media_pipeline'] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
        if ((latest?.id ?? null) !== input.expectedTaskId) throw new ConflictException('Production attempt changed. Reload the current final before review.');
      }
      const locked = await tx.asset.updateMany({ where: { id: assetId, workspaceId, projectId }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new NotFoundException('Asset not found.');
      const asset = await tx.asset.findFirst({ where: { id: assetId, workspaceId, projectId } });
      if (!asset) throw new NotFoundException('Asset not found.');
      if (input.expectedTaskId !== undefined && asset.agentTaskId !== input.expectedTaskId) throw new ConflictException('This asset does not belong to the reviewed production attempt.');
      if (asset.role !== 'final_video' || asset.storageMode !== 'managed_artifact') {
        throw new BadRequestException('Only uploaded final video artifacts can be approved for publishing.');
      }
      if (input.status === 'rejected' && asset.reviewStatus === 'approved') throw new ConflictException('Approved artifacts are immutable. Create a replacement version.');
      const updated = await tx.asset.update({ where: { id: asset.id }, data: {
        reviewStatus: input.status, reviewNote: input.note, reviewedById: userId, reviewedAt: new Date()
      } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'asset.reviewed', entityType: 'Asset', entityId: asset.id,
        metadata: { projectId, previousStatus: asset.reviewStatus, status: input.status, note: input.note, recipeId: asset.recipeId, recipeVersion: asset.recipeVersion } } });
      return updated;
    });
  }

  async readAssetContent(userId: string, workspaceId: string, projectId: string, assetId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const asset = await this.prisma.asset.findFirst({ where: { id: assetId, workspaceId, projectId } });
    if (!asset) throw new NotFoundException('Uploaded asset not found.');
    let storageKey = asset.agentArtifactId;
    if (asset.storageMode === 'creator_upload') {
      const metadata = asset.metadata as { fileVersionId?: string } | null;
      const version = metadata?.fileVersionId ? await this.prisma.fileVersion.findFirst({
        where: {
          id: metadata.fileVersionId,
          workspaceId,
          references: { some: { projectId, workspaceId, role: { in: ['final_video', 'library_upload'] } } },
          storageObject: { backend: 'creator_upload', state: 'committed' }
        },
        include: { storageObject: true }
      }) : null;
      storageKey = version?.storageObject.key ?? null;
    } else if (asset.storageMode === 'managed_artifact') {
      if (!storageKey) {
        storageKey = asset.storageUrl?.startsWith('maxsocial-artifact://')
          ? asset.storageUrl.slice('maxsocial-artifact://'.length)
          : asset.id;
      }
    } else {
      storageKey = null;
    }
    if (!storageKey) throw new NotFoundException('Uploaded asset not found.');
    let path = managedArtifactPath(workspaceId, storageKey);
    let info = await stat(path).catch(() => null);
    if (!info) {
      const fallbackVersion = await this.prisma.fileVersion.findFirst({
        where: {
          workspaceId,
          filename: asset.filename,
          references: { some: { projectId, workspaceId } },
          storageObject: { state: 'committed' }
        },
        include: { storageObject: true },
        orderBy: { createdAt: 'desc' }
      });
      if (fallbackVersion?.storageObject.key) {
        path = managedArtifactPath(workspaceId, fallbackVersion.storageObject.key);
        info = await stat(path).catch(() => null);
      }
    }
    if (!info || (asset.byteSize > 0 && info.size !== asset.byteSize)) throw new NotFoundException('Asset bytes unavailable.');
    return { asset, stream: createReadStream(path) };
  }

  async saveVersion(userId: string, input: SaveContentVersionInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const variant = await this.prisma.contentVariant.findFirst({ where: { id: input.variantId, workspaceId: input.workspaceId } });
    if (!variant) throw new NotFoundException('Content variant not found.');
    return this.prisma.$transaction(async (tx) => {
      const lock = await tx.contentProject.updateMany({ where: { id: variant.projectId, workspaceId: input.workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
      if (!lock.count) throw new ConflictException('Restore the work before editing copy.');
      const current = await tx.contentVariant.findUniqueOrThrow({ where: { id: variant.id } });
      const project = await tx.contentProject.findUniqueOrThrow({ where: { id: variant.projectId } });
      if (project.headRevisionId) {
        if (project.headRevisionId !== project.confirmedRevisionId) throw new ConflictException('Confirm the current Brief before editing platform copy.');
        if (input.expectedVersionId === undefined) throw new BadRequestException('Managed copy editing requires the exact current version.');
      }
      if (input.expectedVersionId !== undefined && input.expectedVersionId !== current.currentVersionId) throw new ConflictException('Copy version changed. Your draft was not saved; reload the current version before editing again.');
      const copyStatus = releaseSafeProjectStatus(await projectHasActiveRelease(tx, input.workspaceId, variant.projectId), 'editing' as const);
      if (copyStatus) await tx.contentProject.update({ where: { id: variant.projectId }, data: { status: copyStatus } });
      const version = await tx.contentVersion.create({ data: { variantId: variant.id, title: input.title.trim(), body: input.body.trim(), editorNote: input.editorNote?.trim() } });
      const updated = await tx.contentVariant.update({ where: { id: variant.id }, data: { title: version.title, body: version.body, currentVersionId: version.id, status: 'editing' }, include: { versions: true } });
      await this.syncVariantToPublishPackages(tx, input.workspaceId, variant.projectId, variant.platform, variant.id, version.id, version.title, version.body);
      await tx.auditEvent.create({ data: { workspaceId: input.workspaceId, actorUserId: userId, action: 'content_version.saved', entityType: 'ContentVariant', entityId: variant.id, metadata: { projectId: variant.projectId, versionId: version.id, contentRevisionId: project.confirmedRevisionId } } });
      return updated;
    });
  }

  private async syncVariantToPublishPackages(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    projectId: string,
    platform: string,
    variantId: string,
    versionId: string,
    title: string,
    body: string
  ) {
    const packages = await tx.publishPackage.findMany({
      where: { workspaceId, projectId },
      orderBy: { createdAt: 'desc' },
      take: 3,
      include: { jobs: { select: { status: true, provider: true } } }
    });
    const frozenPackageIds = new Set<string>();
    for (const pkg of packages) {
      // Confirmed packages are frozen publishing evidence; copy edits only flow into editable drafts.
      if (isPackageFrozen(pkg)) { frozenPackageIds.add(pkg.id); continue; }
      const rawItems = Array.isArray(pkg.packageItems) ? (pkg.packageItems as Array<Record<string, unknown>>) : [];
      let changed = false;
      const nextItems = rawItems.map((item) => {
        if (item.platform === platform || item.variantId === variantId) {
          changed = true;
          return { ...item, variantId, variantVersionId: versionId, title, body };
        }
        return item;
      });
      if (changed) {
        await tx.publishPackage.update({
          where: { id: pkg.id },
          data: { packageItems: nextItems as unknown as Prisma.InputJsonArray }
        });
      }
    }
    const proj = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId }, select: { stageMetadata: true } });
    const meta = (proj?.stageMetadata ?? {}) as Record<string, unknown>;
    const convRelease = meta.conversationRelease as { packageId?: string; variants?: Array<{ id: string; versionId: string }> } | undefined;
    if (convRelease?.variants?.length && !(convRelease.packageId && frozenPackageIds.has(convRelease.packageId))) {
      const nextPins = convRelease.variants.map((pin) => (pin.id === variantId ? { id: variantId, versionId } : pin));
      await tx.contentProject.update({
        where: { id: projectId },
        data: {
          stageMetadata: {
            ...meta,
            conversationRelease: { ...convRelease, variants: nextPins }
          } as unknown as Prisma.InputJsonObject
        }
      });
    }
  }

  async updateVariantReview(userId: string, input: UpdateContentVariantReviewInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const initial = await this.prisma.contentVariant.findFirst({ where: { id: input.variantId, workspaceId: input.workspaceId } });
    if (!initial) throw new NotFoundException('Content variant not found.');
    const action = input.status === 'approved' ? 'content_variant.approved' : 'content_variant.review_requested';
    const updated = await this.prisma.$transaction(async (tx) => {
      const lock = await tx.contentProject.updateMany({ where: { id: initial.projectId, workspaceId: input.workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
      if (!lock.count) throw new ConflictException('Restore the work before reviewing copy.');
      const variant = await tx.contentVariant.findUniqueOrThrow({ where: { id: input.variantId }, include: { project: { include: { variants: true } } } });
      const managed = Boolean(variant.project.headRevisionId);
      if (managed) {
        if (variant.project.headRevisionId !== variant.project.confirmedRevisionId) throw new ConflictException('Confirm the current Brief before reviewing platform copy.');
        if (input.expectedVersionId === undefined) throw new BadRequestException('Managed copy review requires the exact current version.');
      }
      if (input.expectedVersionId !== undefined && input.expectedVersionId !== variant.currentVersionId) throw new ConflictException('Copy version changed. Reload and review the current version.');
      if (input.status === 'ready_for_review' && variant.status === 'approved') throw new BadRequestException('Approved copy cannot return to review without a new version.');
      if (input.status === 'approved' && !['ready_for_review', 'approved'].includes(variant.status)) throw new BadRequestException('Only review-ready variants can be approved.');
      const reviewed = await tx.contentVariant.update({ where: { id: variant.id }, data: { status: input.status }, include: { versions: true } });
      if (managed && input.status === 'approved') {
        const currentVersion = reviewed.versions.find((version) => version.id === reviewed.currentVersionId);
        if (!currentVersion || !variant.project.confirmedRevisionId) throw new ConflictException('Current platform version is unavailable.');
        const fileVersionIds = await requireApprovedCreatorFinals(tx, input.workspaceId, variant.projectId, variant.project.confirmedRevisionId);
        await tx.reviewDecision.create({
          data: {
            workspaceId: input.workspaceId,
            projectId: variant.projectId,
            subjectType: 'content_version',
            contentVersionId: currentVersion.id,
            action: 'approve',
            contentDigest: contentVersionContentDigest(currentVersion),
            dependencyDigest: contentVersionDependencyDigest({ contentRevisionId: variant.project.confirmedRevisionId, platform: variant.platform, fileVersionIds }),
            purpose: 'release_copy_review',
            actorUserId: userId,
            reason: input.reviewNote?.trim() || 'Approved exact platform copy for release.'
          }
        });
      }
      const reviewStatus = releaseSafeProjectStatus(
        await projectHasActiveRelease(tx, input.workspaceId, variant.projectId),
        getNextProjectReviewStatus(variant.project.variants, variant.id, input.status)
      );
      if (reviewStatus) await tx.contentProject.update({ where: { id: variant.projectId }, data: { status: reviewStatus } });
      await tx.auditEvent.create({ data: { workspaceId: input.workspaceId, actorUserId: userId, action, entityType: 'ContentVariant', entityId: variant.id, metadata: { projectId: variant.projectId, platform: variant.platform, status: input.status, versionId: variant.currentVersionId, contentRevisionId: variant.project.confirmedRevisionId, reviewNote: input.reviewNote?.trim() || null } } });
      return reviewed;
    });
    await this.createNotification({ workspaceId: input.workspaceId, userId, type: action, title: input.status === 'approved' ? 'Content variant approved' : 'Content variant ready for review', body: `${updated.title} is ${input.status}.`, entityType: 'ContentVariant', entityId: updated.id, metadata: { projectId: updated.projectId, platform: updated.platform, status: input.status, versionId: updated.currentVersionId } });
    return updated;
  }

  private async createNotification(input: {
    workspaceId: string;
    userId: string;
    type: string;
    title: string;
    body: string;
    entityType?: string;
    entityId?: string;
    metadata?: Prisma.InputJsonValue;
  }) {
    const notification = await this.prisma.notification.create({
      data: {
        workspaceId: input.workspaceId,
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: input.metadata
      }
    });

    await this.notificationDelivery.enqueueForNotification(notification);

    return notification;
  }

  private async requireProject(workspaceId: string, projectId: string) {
    const project = await this.prisma.contentProject.findFirst({
      where: { id: projectId, workspaceId },
      include: projectInclude
    });

    if (!project) {
      throw new NotFoundException('Content project not found.');
    }

    return project;
  }

  private async requireContentSeries(workspaceId: string, seriesId: string) {
    const series = await this.prisma.contentSeries.findFirst({
      where: { id: seriesId, workspaceId }
    });

    if (!series) {
      throw new NotFoundException('Content series not found.');
    }

    return series;
  }

  private async ensureTestProvider(workspaceId: string) {
    const existing = await this.prisma.aiProvider.findFirst({
      where: {
        workspaceId,
        type: 'test'
      }
    });

    if (existing) {
      return existing;
    }

    return this.prisma.aiProvider.create({
      data: {
        workspaceId,
        name: 'MVP Test Provider',
        type: 'test',
        defaultModel: 'deterministic-variant-v1',
        healthStatus: 'healthy',
        healthMessage: 'Deterministic MVP provider is available.'
      }
    });
  }

  private async resolveProviderRoute(workspaceId: string, capability: 'variant_generation') {
    const existingRoute = await this.prisma.aiProviderRoute.findUnique({
      where: {
        workspaceId_capability: {
          workspaceId,
          capability
        }
      },
      include: { provider: true }
    });

    if (existingRoute) {
      if (!existingRoute.enabled) {
        throw new BadRequestException('AI provider route is disabled.');
      }

      return existingRoute;
    }

    const provider = await this.ensureTestProvider(workspaceId);
    return this.prisma.aiProviderRoute.create({
      data: {
        workspaceId,
        capability,
        providerId: provider.id,
        model: provider.defaultModel ?? 'deterministic-variant-v1',
        enabled: true,
        priority: 100
      },
      include: { provider: true }
    });
  }

  private async ensureVariantPrompt(workspaceId: string) {
    const existing = await this.prisma.promptTemplate.findFirst({
      where: {
        workspaceId,
        key: 'variant_generation'
      },
      orderBy: { version: 'desc' }
    });

    if (existing) {
      return existing;
    }

    return this.prisma.promptTemplate.create({
      data: {
        workspaceId,
        key: 'variant_generation',
        version: 1,
        content: 'Generate platform-specific content variants from a topic and project brief.'
      }
    });
  }

  private async requireAiUsageWithinLimits(
    workspaceId: string,
    provider: {
      id: string;
      type: string;
      enabled: boolean;
      defaultModel: string | null;
      dailyRunLimit: number | null;
      monthlyCostLimit: Prisma.Decimal | null;
    }
  ) {
    if (!provider.enabled) {
      throw new BadRequestException('AI provider is disabled.');
    }

    if (!provider.defaultModel) {
      throw new BadRequestException('AI provider does not have a default model.');
    }

    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    if (provider.dailyRunLimit !== null) {
      const runsToday = await this.prisma.aiTaskRun.count({
        where: {
          workspaceId,
          providerId: provider.id,
          createdAt: { gte: dayStart }
        }
      });

      if (runsToday >= provider.dailyRunLimit) {
        throw new HttpException('AI provider daily run limit reached.', HttpStatus.TOO_MANY_REQUESTS);
      }
    }

    if (provider.monthlyCostLimit !== null) {
      const costAggregate = await this.prisma.aiTaskRun.aggregate({
        where: {
          workspaceId,
          providerId: provider.id,
          createdAt: { gte: monthStart }
        },
        _sum: { cost: true }
      });
      const monthlyCost = costAggregate._sum.cost ?? new Prisma.Decimal(0);

      if (monthlyCost.greaterThanOrEqualTo(provider.monthlyCostLimit)) {
        throw new HttpException('AI provider monthly cost limit reached.', HttpStatus.TOO_MANY_REQUESTS);
      }
    }
  }

  private async createVariantDrafts(input: {
    input: GenerateVariantsInput;
    model: string;
    project: Awaited<ReturnType<ProjectService['requireProject']>>;
    provider: {
      id: string;
      type: string;
      defaultModel: string | null;
    };
    runId: string;
  }) {
    try {
      if (input.provider.type === 'test') {
        return input.input.platforms.map((platform) => ({
          platform,
          ...createPlatformDraft(platform, input.project.title, input.project.topic.title, input.project.topic.angle)
        }));
      }

      if (input.provider.type === 'openai') {
        return await runOpenAiVariantGeneration({
          model: input.model,
          platforms: input.input.platforms,
          projectTitle: input.project.title,
          projectBrief: input.project.brief,
          topicTitle: input.project.topic.title,
          topicAngle: input.project.topic.angle
        });
      }

      if (input.provider.type === 'anthropic') {
        return await runAnthropicVariantGeneration({
          model: input.model,
          platforms: input.input.platforms,
          projectTitle: input.project.title,
          projectBrief: input.project.brief,
          topicTitle: input.project.topic.title,
          topicAngle: input.project.topic.angle
        });
      }

      throw new BadRequestException(
        'AI provider live invocation is not enabled for this provider type yet. Keep the deterministic provider routed until a reviewed real provider rollout is active.'
      );
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'AI provider invocation failed.';
      await this.prisma.aiTaskRun.update({
        where: { id: input.runId },
        data: {
          status: 'failed',
          failureReason: message,
          completedAt: new Date()
        }
      });

      if (caught instanceof HttpException) {
        throw caught;
      }

      throw new BadRequestException(message);
    }
  }
}

type InspirationWorkSource = {
  id: string;
  authorName: string | null;
  content: string;
  hook: string | null;
  sourceUrl: string | null;
};

function createInspirationWorkBrief(inspiration: InspirationWorkSource) {
  return [
    inspiration.hook?.trim(),
    inspiration.content.trim(),
    inspiration.sourceUrl ? `Source: ${inspiration.sourceUrl}` : null
  ]
    .filter((value): value is string => Boolean(value))
    .join('\n\n')
    .slice(0, 4000);
}

function createInspirationSourceNote(inspiration: InspirationWorkSource) {
  return [
    `Created from inspiration ${inspiration.id}.`,
    inspiration.authorName ? `Author: ${inspiration.authorName}` : null,
    inspiration.hook?.trim() || null
  ]
    .filter((value): value is string => Boolean(value))
    .join('\n')
    .slice(0, 2000);
}

async function requireApprovedCreatorFinals(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  projectId: string,
  contentRevisionId: string
) {
  const references = await tx.fileReference.findMany({
    where: {
      workspaceId,
      projectId,
      role: 'final_video',
      version: { projectRevisionId: contentRevisionId, storageObject: { state: 'committed' } }
    },
    include: {
      file: { select: { headVersionId: true } },
      version: { include: { reviewDecisions: { where: { projectId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] } } }
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
  });
  const current = references.filter((reference) => reference.file.headVersionId === reference.version.id);
  if (current.length !== 1) throw new ConflictException('Exactly one current final FileVersion is required before platform approval.');
  const reference = current[0]!;
  const decision = reference.version.reviewDecisions[0];
  if (
    decision?.action !== 'approve'
    || decision.contentDigest !== reference.version.sha256
    || decision.dependencyDigest !== fileDependencyDigest(reference.version, reference.role)
  ) {
    throw new ConflictException('Approve the exact current final FileVersion before platform approval.');
  }
  return [reference.version.id];
}

const projectInclude = {
  topic: true,
  series: true,
  planItem: {
    select: {
      id: true,
      planId: true,
      status: true,
      plannedFor: true
    }
  },
  variants: {
    include: { versions: true },
    orderBy: { createdAt: 'asc' as const }
  },
  aiTaskRuns: {
    orderBy: { createdAt: 'desc' as const },
    take: 10
  },
  assets: {
    orderBy: { createdAt: 'desc' as const },
    take: 20
  }
};

function isRestorableProjectStatus(value: string | null): value is 'planning' | 'generating' | 'editing' | 'reviewing' | 'approved' | 'failed' {
  return ['planning', 'generating', 'editing', 'reviewing', 'approved', 'failed'].includes(value ?? '');
}

function summarizeProjectAssets(assets: ProjectWithWorkDetail['assets']) {
  return {
    total: assets.length,
    video: assets.filter((asset) => asset.kind === 'video' || asset.contentType.startsWith('video/')).length,
    image: assets.filter((asset) => asset.kind === 'image' || asset.kind === 'cover' || asset.contentType.startsWith('image/')).length,
    audio: assets.filter((asset) => asset.kind === 'audio' || asset.contentType.startsWith('audio/')).length,
    externalUrl: assets.filter((asset) => asset.storageUrl?.startsWith('http://') || asset.storageUrl?.startsWith('https://')).length,
    localFile: assets.filter((asset) => asset.storageUrl?.startsWith('file://')).length
  };
}

const aiTaskRunInclude = {
  project: {
    select: {
      id: true,
      title: true,
      status: true
    }
  },
  provider: {
    select: {
      id: true,
      name: true,
      type: true,
      enabled: true,
      healthStatus: true,
      secretStatus: true
    }
  },
  promptTemplate: {
    select: {
      id: true,
      key: true,
      version: true
    }
  }
};

type AiTaskRunWithDiagnostics = Prisma.AiTaskRunGetPayload<{
  include: typeof aiTaskRunInclude;
}>;

type ProjectWithWorkDetail = Prisma.ContentProjectGetPayload<{
  include: typeof projectInclude;
}>;

type AgentTaskWithWorkDetail = Prisma.AgentTaskGetPayload<{
  include: {
    artifacts: true;
    events: true;
    runs: true;
  };
}>;

type PublishPackageWithWorkDetail = Prisma.PublishPackageGetPayload<{
  include: {
    jobs: {
      include: { channel: true };
    };
  };
}>;

type AuditEventWithWorkDetail = Prisma.AuditEventGetPayload<Record<string, never>>;

type WorkStageKey = 'brief' | 'script' | 'assets' | 'preview' | 'final' | 'package' | 'release';

function createWorkDetailView(
  project: ProjectWithWorkDetail,
  related: {
    agentTasks: AgentTaskWithWorkDetail[];
    agentAuditEvents: AuditEventWithWorkDetail[];
    publishPackages: PublishPackageWithWorkDetail[];
  }
) {
  const latestPackage = related.publishPackages.find((item) => item.status !== 'archived')
    ?? related.publishPackages[0]
    ?? null;
  const publishJobs = related.publishPackages.flatMap((item) => item.jobs);
  const completedMediaTasks = related.agentTasks.filter((task) => task.status === 'completed');
  const agentLink = findLinkedAgent(project, related.agentTasks, related.agentAuditEvents);
  const stageChecklist = createWorkStageChecklist(project, related.agentTasks, latestPackage);
  const persistedStage = normalizeWorkStage(project.currentStage);
  const currentStage = persistedStage ?? stageChecklist.find((stage) => !stage.completed)?.key ?? 'release';

  return {
    provider: 'work_detail',
    work: project,
    linkedAgent: agentLink,
    currentStage,
    stageChecklist,
    mediaTasks: related.agentTasks,
    assets: project.assets,
    publishPackages: related.publishPackages,
    publishJobs,
    readiness: {
      canGenerateVariants: Boolean(project.brief?.trim()),
      canCreateMediaTask: project.variants.length > 0 || Boolean(project.brief?.trim()),
      canCreatePublishPackage: project.variants.length > 0 && project.variants.every((variant) => variant.status === 'approved'),
      canRunExternalDelivery: publishJobs.some((job) => job.status === 'scheduled' && job.provider !== 'manual_handoff' && Boolean(job.channelId)),
      completedMediaTaskCount: completedMediaTasks.length,
      assetCount: project.assets.length,
      media: summarizeProjectAssets(project.assets)
    },
    nextActions: createWorkNextActions(stageChecklist, latestPackage, publishJobs)
  };
}

function createWorkStageChecklist(
  project: ProjectWithWorkDetail,
  agentTasks: AgentTaskWithWorkDetail[],
  publishPackage: PublishPackageWithWorkDetail | null
): Array<{ key: WorkStageKey; label: string; completed: boolean; status: 'done' | 'active' | 'blocked'; detail: string }> {
  const hasBrief = Boolean(project.brief?.trim());
  const hasScript = project.variants.length > 0;
  const hasAssets = project.assets.length > 0 || agentTasks.some((task) => task.status === 'completed');
  const review = workReviewSnapshot({ ...project, agentTasks, variants: [...project.variants].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id)), assets: [...project.assets].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id)) });
  const hasPreview = review.eligibleAssets.some((asset) => asset.role === 'preview' && asset.storageMode === 'managed_artifact');
  const hasFinal = review.final?.reviewStatus === 'approved' && (!review.task || review.task.status === 'completed');
  const items = publishPackage ? handoffItemsSchema.safeParse(publishPackage.packageItems) : null;
  const hasReadyPackage = publishPackage?.status === 'ready' && Boolean(items?.success && packageSnapshotMatches(items.data, review));
  const releaseJobs = publishPackage?.status === 'archived' ? [] : publishPackage?.jobs ?? [];
  const hasRelease = isWorkReleaseComplete(releaseJobs, requiredPublishPlatforms(publishPackage?.packageItems, project.topic.targetPlatforms));
  const stages: Array<{ key: WorkStageKey; label: string; completed: boolean; detail: string }> = [
    {
      key: 'brief',
      label: 'Brief confirmed',
      completed: hasBrief,
      detail: hasBrief ? 'Work brief is available.' : 'Confirm the work brief with an agent.'
    },
    {
      key: 'script',
      label: 'Script or variants ready',
      completed: hasScript,
      detail: hasScript ? `${project.variants.length} variants are attached.` : 'Generate platform variants or script output.'
    },
    {
      key: 'assets',
      label: 'Assets prepared',
      completed: hasAssets,
      detail: hasAssets ? `${project.assets.length} assets are attached.` : 'Create voiceover, visual, or media pipeline tasks.'
    },
    {
      key: 'preview',
      label: 'Preview available',
      completed: hasPreview,
      detail: hasPreview ? 'An uploaded preview is available.' : 'Render a preview when video output is needed.'
    },
    {
      key: 'final',
      label: 'Final media ready',
      completed: hasFinal,
      detail: hasFinal ? 'Final media has been explicitly approved.' : 'Complete final media production.'
    },
    {
      key: 'package',
      label: 'Publish package ready',
      completed: hasReadyPackage,
      detail: hasReadyPackage ? 'A ready publish package exists.' : 'Approve variants and create a publish package.'
    },
    {
      key: 'release',
      label: 'Release completed',
      completed: hasRelease,
      detail: hasRelease
        ? 'All non-cancelled publish jobs in the current package have published.'
        : `${releaseJobs.filter((job) => job.status === 'published').length}/${releaseJobs.filter((job) => job.status !== 'cancelled').length} publish jobs completed; resolve pending or failed delivery.`
    }
  ];
  const persistedStage = normalizeWorkStage(project.currentStage);
  const persistedStageIndex = persistedStage
    ? stages.findIndex((stage) => stage.key === persistedStage && !stage.completed)
    : -1;
  const activeIndex = persistedStageIndex >= 0 ? persistedStageIndex : stages.findIndex((stage) => !stage.completed);

  return stages.map((stage, index) => ({
    ...stage,
    status: stage.completed ? 'done' : index === activeIndex ? 'active' : 'blocked'
  }));
}

function createWorkNextActions(
  stages: ReturnType<typeof createWorkStageChecklist>,
  publishPackage: PublishPackageWithWorkDetail | null,
  publishJobs: PublishPackageWithWorkDetail['jobs']
) {
  const active = stages.find((stage) => stage.status === 'active');

  if (!active) {
    return ['Record publishing metrics and feed the result into the next planning cycle.'];
  }

  if (active.key === 'package' && publishPackage?.status === 'draft') {
    return ['Resolve publish package checklist blockers before scheduling delivery.'];
  }

  if (active.key === 'release' && publishJobs.some((job) => job.provider === 'manual_handoff')) {
    return ['Use the per-platform manual handoff to copy approved content, download final media and record release evidence. No adapter is invoked.'];
  }

  if (active.key === 'release' && publishJobs.length > 0) {
    return ['Run provider preflight and external delivery with explicit confirmation.'];
  }

  const actionByStage: Record<WorkStageKey, string> = {
    brief: 'Continue the agent conversation until the brief is specific enough to create work.',
    script: 'Generate platform variants or ask the agent to produce a script.',
    assets: 'Create a voiceover, render, or media pipeline task from this work.',
    preview: 'Render a preview and review timing, voice, and visual fit.',
    final: 'Complete the final media pipeline and attach the output assets.',
    package: 'Approve variants and create a publish package.',
    release: 'Schedule publishing or run controlled external delivery.'
  };

  return [actionByStage[active.key]];
}

function findLinkedAgent(
  project: ProjectWithWorkDetail,
  agentTasks: AgentTaskWithWorkDetail[],
  auditEvents: AuditEventWithWorkDetail[]
) {
  const stageMetadata = isRecord(project.stageMetadata) ? project.stageMetadata : null;
  const creationMetadata = auditEvents
    .filter((event) => event.action === 'content_project.created_from_agent')
    .map((event) => event.metadata)
    .find((metadata) => isRecord(metadata) && typeof metadata.agentId === 'string');
  const taskInput = agentTasks.map((task) => task.input).find((input) => isRecord(input) && typeof input.agentId === 'string');
  let agentId: string | null = null;
  if (typeof project.agentProfileId === 'string' && project.agentProfileId.length > 0) {
    agentId = project.agentProfileId;
  } else if (isRecord(creationMetadata) && typeof creationMetadata.agentId === 'string') {
    agentId = creationMetadata.agentId;
  } else if (isRecord(taskInput) && typeof taskInput.agentId === 'string') {
    agentId = taskInput.agentId;
  }

  let conversationMetadata: Record<string, unknown> | null = null;
  if (stageMetadata && typeof stageMetadata.conversationId === 'string') {
    conversationMetadata = stageMetadata;
  } else if (isRecord(creationMetadata) && typeof creationMetadata.conversationId === 'string') {
    conversationMetadata = creationMetadata;
  } else {
    conversationMetadata = findRecord(
      auditEvents.map((event) => event.metadata),
      (metadata) => typeof metadata.conversationId === 'string'
    );
  }

  return {
    agentId,
    conversationId: isRecord(conversationMetadata) && typeof conversationMetadata.conversationId === 'string'
      ? conversationMetadata.conversationId
      : null,
    source: agentId ? 'agent' : project.topic.sourceType
  };
}

function normalizeWorkStage(value: unknown): WorkStageKey | null {
  return value === 'brief' ||
    value === 'script' ||
    value === 'assets' ||
    value === 'preview' ||
    value === 'final' ||
    value === 'package' ||
    value === 'release'
    ? value
    : null;
}

function mergeWorkStageMetadata(
  value: unknown,
  update: {
    stage: WorkStageKey;
    taskId?: string;
    kind?: string;
    agentId?: string | null;
    expectedOutput?: string;
    variantCount?: number;
    aiTaskRunId?: string;
  }
) {
  const base = isRecord(value) ? { ...value } : {};
  const stages = isRecord(base.stages) ? { ...base.stages } : {};
  const existingStageValue = stages[update.stage];
  const existingStage = isRecord(existingStageValue) ? { ...existingStageValue } : {};

  stages[update.stage] = {
    ...existingStage,
    status: 'active',
    updatedAt: new Date().toISOString(),
    ...(update.taskId ? { taskId: update.taskId } : {}),
    ...(update.kind ? { kind: update.kind } : {}),
    ...(update.agentId ? { agentId: update.agentId } : {}),
    ...(update.expectedOutput ? { expectedOutput: update.expectedOutput } : {}),
    ...(typeof update.variantCount === 'number' ? { variantCount: update.variantCount } : {}),
    ...(update.aiTaskRunId ? { aiTaskRunId: update.aiTaskRunId } : {})
  };

  return {
    ...base,
    currentStage: update.stage,
    stages
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function findRecord(
  values: unknown[],
  predicate: (value: Record<string, unknown>) => boolean
): Record<string, unknown> | null {
  for (const value of values) {
    if (isRecord(value) && predicate(value)) {
      return value;
    }
  }

  return null;
}

function getNextProjectReviewStatus(
  variants: Array<{ id: string; status: string }>,
  reviewedVariantId: string,
  reviewedStatus: 'ready_for_review' | 'approved'
) {
  const nextStatuses = variants.map((variant) =>
    variant.id === reviewedVariantId ? reviewedStatus : variant.status
  );

  return nextStatuses.length > 0 && nextStatuses.every((status) => status === 'approved')
    ? 'approved'
    : 'reviewing';
}

function createRetryGenerateVariantsInput(
  run: AiTaskRunWithDiagnostics,
  workspaceId: string
): GenerateVariantsInput {
  const parsed = generateVariantsInputSchema.safeParse(run.input);
  if (!parsed.success) {
    throw new BadRequestException('AI task run input cannot be retried.');
  }

  if (parsed.data.workspaceId !== workspaceId || parsed.data.projectId !== run.projectId) {
    throw new BadRequestException('AI task run retry input does not match the original workspace and project.');
  }

  return parsed.data;
}

function createAiTaskRunDiagnosticChecks(run: AiTaskRunWithDiagnostics) {
  return [
    {
      key: 'project_present',
      label: 'Content project context is available',
      passed: Boolean(run.project)
    },
    {
      key: 'provider_present',
      label: 'AI provider context is available',
      passed: Boolean(run.provider)
    },
    {
      key: 'provider_enabled',
      label: 'AI provider is enabled',
      passed: Boolean(run.provider?.enabled)
    },
    {
      key: 'prompt_present',
      label: 'Prompt template context is available',
      passed: Boolean(run.promptTemplate)
    },
    {
      key: 'failure_visible',
      label: 'Failure reason is visible when needed',
      passed: run.status !== 'failed' || Boolean(run.failureReason)
    },
    {
      key: 'secret_safe',
      label: 'Diagnostics return secret posture and env names only, not plaintext provider secrets',
      passed: true
    }
  ];
}

function createAiTaskRunRecommendations(run: AiTaskRunWithDiagnostics) {
  const failureReason = run.failureReason?.toLowerCase() ?? '';

  if (run.status === 'running') {
    return [
      'Check whether the provider invocation is still active before starting another generation.',
      'If the run stays running, inspect provider readiness and route configuration.'
    ];
  }

  if (run.status === 'completed') {
    return [
      'Review generated variants and continue to validation and publish package creation.',
      'Use the recorded provider, model, prompt version, and cost when comparing generation quality.'
    ];
  }

  if (run.status !== 'failed') {
    return [
      'Confirm the provider route, model, and prompt version before running generation.',
      'Use the deterministic provider while staged external providers are being prepared.'
    ];
  }

  if (failureReason.includes('real invocation') && failureReason.includes('disabled')) {
    return [
      'Keep the deterministic provider route active until the real provider rollout is reviewed.',
      'Review provider readiness blockers and only enable the rollout gate after credentials and smoke boundaries are ready.'
    ];
  }

  if (failureReason.includes('api_key') || failureReason.includes('credential') || failureReason.includes('secret')) {
    return [
      'Configure the provider secret posture and API process environment reference before retrying generation.',
      'Do not store plaintext provider secrets in MaxSocial records or prompt metadata.'
    ];
  }

  if (failureReason.includes('limit')) {
    return [
      'Review provider daily run and monthly cost limits before retrying.',
      'Use a lower-priority route or deterministic provider if the limit is intentional.'
    ];
  }

  if (failureReason.includes('route')) {
    return [
      'Review the variant_generation provider route and model selection.',
      'Restore the deterministic provider route if the staged provider is not ready.'
    ];
  }

  return [
    'Review the failure reason, provider readiness, selected model, and prompt version.',
    'Retry generation only after the route/provider blocker is resolved.'
  ];
}

function createPlatformDraft(
  platform: ChannelPlatform,
  projectTitle: string,
  topicTitle: string,
  topicAngle: string | null
) {
  const platformLabel = platform.replace(/_/g, ' ');
  const angle = topicAngle || `Make ${topicTitle} concrete and useful.`;

  return {
    title: `${projectTitle} for ${platformLabel}`,
    body: [
      `${projectTitle}`,
      '',
      `Hook: ${angle}`,
      '',
      `Draft this as a ${platformLabel} post with a clear opening, useful middle, and practical next step.`,
      '',
      'MVP note: this draft was generated by the deterministic test provider.'
    ].join('\n')
  };
}

function mediaStageForTaskKind(kind: CreateProjectMediaTaskInput['kind']) {
  if (kind === 'voiceover') {
    return 'voiceover';
  }

  if (kind === 'render') {
    return 'preview';
  }

  return 'final_media';
}

function workStageForMediaTaskKind(kind: CreateProjectMediaTaskInput['kind']): WorkStageKey {
  if (kind === 'voiceover') {
    return 'assets';
  }

  if (kind === 'render') {
    return 'preview';
  }

  return 'final';
}

function estimateAiRunCost(model: string, variantCount: number) {
  if (
    model === 'deterministic-variant-fast-v1' ||
    model === 'gpt-4.1-mini' ||
    model === 'claude-3-5-haiku-latest'
  ) {
    return new Prisma.Decimal(variantCount).mul(0);
  }

  return new Prisma.Decimal(0);
}

async function runOpenAiVariantGeneration(input: {
  model: string;
  platforms: ChannelPlatform[];
  projectTitle: string;
  projectBrief: string | null;
  topicTitle: string;
  topicAngle: string | null;
}) {
  if (process.env.MAXSOCIAL_OPENAI_REAL_INVOKE_ENABLED !== 'true') {
    throw new BadRequestException(
      'OpenAI real invocation is wired but disabled by MAXSOCIAL_OPENAI_REAL_INVOKE_ENABLED.'
    );
  }

  const apiKey = process.env.MAXSOCIAL_OPENAI_API_KEY;
  if (!apiKey) {
    throw new BadRequestException('OpenAI real invocation requires MAXSOCIAL_OPENAI_API_KEY in the API environment.');
  }

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: input.model,
      input: [
        {
          role: 'system',
          content:
            'You generate concise platform-specific social content drafts. Return strict JSON only.'
        },
        {
          role: 'user',
          content: JSON.stringify({
            instruction:
              'Return an array named variants. Each item must include platform, title, and body. Use exactly the requested platforms.',
            projectTitle: input.projectTitle,
            projectBrief: input.projectBrief,
            topicTitle: input.topicTitle,
            topicAngle: input.topicAngle,
            platforms: input.platforms
          })
        }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'maxsocial_variants',
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['variants'],
            properties: {
              variants: {
                type: 'array',
                minItems: input.platforms.length,
                maxItems: input.platforms.length,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['platform', 'title', 'body'],
                  properties: {
                    platform: { type: 'string' },
                    title: { type: 'string' },
                    body: { type: 'string' }
                  }
                }
              }
            }
          }
        }
      }
    }),
    signal: AbortSignal.timeout(30_000)
  });
  const text = await response.text();
  const body = parseProviderJson(text);

  if (!response.ok) {
    throw new BadRequestException(classifyOpenAiError(response.status, body));
  }

  const outputText = getOpenAiOutputText(body);
  if (!outputText) {
    throw new BadRequestException('OpenAI response did not include output text.');
  }

  return parseVariantDrafts({
    outputText,
    platforms: input.platforms,
    projectTitle: input.projectTitle,
    providerName: 'OpenAI'
  });
}

async function runAnthropicVariantGeneration(input: {
  model: string;
  platforms: ChannelPlatform[];
  projectTitle: string;
  projectBrief: string | null;
  topicTitle: string;
  topicAngle: string | null;
}) {
  if (process.env.MAXSOCIAL_ANTHROPIC_REAL_INVOKE_ENABLED !== 'true') {
    throw new BadRequestException(
      'Anthropic real invocation is wired but disabled by MAXSOCIAL_ANTHROPIC_REAL_INVOKE_ENABLED.'
    );
  }

  const apiKey = process.env.MAXSOCIAL_ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new BadRequestException(
      'Anthropic real invocation requires MAXSOCIAL_ANTHROPIC_API_KEY in the API environment.'
    );
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      'x-api-key': apiKey
    },
    body: JSON.stringify({
      model: input.model,
      max_tokens: 2000,
      system: 'You generate concise platform-specific social content drafts. Return strict JSON only.',
      messages: [
        {
          role: 'user',
          content: JSON.stringify({
            instruction:
              'Return JSON with an array named variants. Each item must include platform, title, and body. Use exactly the requested platforms.',
            projectTitle: input.projectTitle,
            projectBrief: input.projectBrief,
            topicTitle: input.topicTitle,
            topicAngle: input.topicAngle,
            platforms: input.platforms
          })
        }
      ]
    }),
    signal: AbortSignal.timeout(30_000)
  });
  const text = await response.text();
  const body = parseProviderJson(text);

  if (!response.ok) {
    throw new BadRequestException(classifyAnthropicError(response.status, body));
  }

  const outputText = getAnthropicOutputText(body);
  if (!outputText) {
    throw new BadRequestException('Anthropic response did not include output text.');
  }

  return parseVariantDrafts({
    outputText,
    platforms: input.platforms,
    projectTitle: input.projectTitle,
    providerName: 'Anthropic'
  });
}

function parseVariantDrafts(input: {
  outputText: string;
  platforms: ChannelPlatform[];
  projectTitle: string;
  providerName: string;
}) {
  const parsed = parseProviderJson(input.outputText);
  const variants = Array.isArray(parsed?.variants) ? parsed.variants : [];
  const requested = new Set(input.platforms);
  const drafts = variants
    .filter((item): item is { platform: ChannelPlatform; title: string; body: string } =>
      typeof item?.platform === 'string' &&
      requested.has(item.platform as ChannelPlatform) &&
      typeof item.title === 'string' &&
      typeof item.body === 'string'
    )
    .map((item) => ({
      platform: item.platform,
      title: item.title.trim().slice(0, 200) || `${input.projectTitle} for ${item.platform}`,
      body: item.body.trim().slice(0, 10000)
    }));

  if (drafts.length !== input.platforms.length) {
    throw new BadRequestException(
      `${input.providerName} response did not return one valid draft per requested platform.`
    );
  }

  return drafts;
}

function parseProviderJson(text: string) {
  if (!text) {
    return null;
  }

  try {
    const parsed = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function getOpenAiOutputText(body: Record<string, unknown> | null) {
  if (typeof body?.output_text === 'string') {
    return body.output_text;
  }

  const output = Array.isArray(body?.output) ? body.output : [];
  for (const item of output) {
    if (!item || typeof item !== 'object') {
      continue;
    }

    const content = Array.isArray((item as Record<string, unknown>).content)
      ? ((item as Record<string, unknown>).content as unknown[])
      : [];
    for (const part of content) {
      if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
        return (part as Record<string, string>).text;
      }
    }
  }

  return null;
}

function getAnthropicOutputText(body: Record<string, unknown> | null) {
  const content = Array.isArray(body?.content) ? body.content : [];
  const textParts = content
    .map((part) =>
      part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string'
        ? (part as Record<string, string>).text
        : ''
    )
    .filter(Boolean);

  return textParts.length > 0 ? textParts.join('\n') : null;
}

function classifyOpenAiError(statusCode: number, body: Record<string, unknown> | null) {
  const error = body?.error && typeof body.error === 'object' ? body.error as Record<string, unknown> : null;
  const message = typeof error?.message === 'string' ? error.message : 'OpenAI provider request failed.';

  if (statusCode === 401 || statusCode === 403) {
    return `OpenAI credential rejected: ${message}`;
  }

  if (statusCode === 429) {
    return `OpenAI rate limit reached: ${message}`;
  }

  if (statusCode >= 500) {
    return `OpenAI provider unavailable: ${message}`;
  }

  return `OpenAI provider error: ${message}`;
}

function classifyAnthropicError(statusCode: number, body: Record<string, unknown> | null) {
  const error = body?.error && typeof body.error === 'object' ? body.error as Record<string, unknown> : null;
  const message = typeof error?.message === 'string' ? error.message : 'Anthropic provider request failed.';

  if (statusCode === 401 || statusCode === 403) {
    return `Anthropic credential rejected: ${message}`;
  }

  if (statusCode === 429) {
    return `Anthropic rate limit reached: ${message}`;
  }

  if (statusCode >= 500) {
    return `Anthropic provider unavailable: ${message}`;
  }

  return `Anthropic provider error: ${message}`;
}
