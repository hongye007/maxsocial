import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import { isWorkReleaseComplete, requiredPublishPlatforms } from '@maxsocial/shared';
import type {
  ConfirmContentPlanInput,
  ContentGoal,
  CreateContentSeriesInput,
  GenerateContentPlanInput,
  SeriesizeContentProjectInput,
  UpdateContentProjectOperationsInput,
  UpdateContentSeriesInput,
  UpsertContentStrategyInput
} from '@maxsocial/shared';

import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

const contentOperatorRoles = ['owner', 'admin', 'editor', 'operator'] as const;

@Injectable()
export class ContentOperationsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService,
    @Inject(NotificationDeliveryService)
    private readonly notificationDelivery: NotificationDeliveryService
  ) {}

  async listStrategies(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.contentStrategy.findMany({
      where: { workspaceId },
      include: {
        channel: true,
        _count: { select: { series: true, plans: true } }
      },
      orderBy: [{ channelId: 'asc' }, { updatedAt: 'desc' }]
    });
  }

  async upsertStrategy(userId: string, input: UpsertContentStrategyInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, [...contentOperatorRoles]);

    if (input.channelId) {
      await this.requireChannel(input.workspaceId, input.channelId);
    }

    const scopeKey = input.channelId ? `channel:${input.channelId}` : 'workspace';
    const strategyData = {
      channelId: input.channelId ?? null,
      name: input.name.trim(),
      positioning: input.positioning.trim(),
      audience: input.audience.trim(),
      audiencePromise: input.audiencePromise.trim(),
      contentPillars: normalizeStringList(input.contentPillars),
      corePoints: normalizeStringList(input.corePoints),
      voice: input.voice.trim(),
      visualStyle: input.visualStyle?.trim() || null,
      growthStage: input.growthStage,
      targetCadencePerWeek: input.targetCadencePerWeek,
      inventoryBufferDays: input.inventoryBufferDays,
      contentMix: input.contentMix as Prisma.InputJsonObject
    };

    const strategy = await this.prisma.contentStrategy.upsert({
      where: {
        workspaceId_scopeKey: {
          workspaceId: input.workspaceId,
          scopeKey
        }
      },
      create: {
        workspaceId: input.workspaceId,
        scopeKey,
        ...strategyData
      },
      update: strategyData,
      include: {
        channel: true,
        _count: { select: { series: true, plans: true } }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'content_strategy.upserted',
        entityType: 'ContentStrategy',
        entityId: strategy.id,
        metadata: {
          scopeKey,
          channelId: strategy.channelId,
          growthStage: strategy.growthStage,
          targetCadencePerWeek: strategy.targetCadencePerWeek,
          inventoryBufferDays: strategy.inventoryBufferDays
        }
      }
    });

    return strategy;
  }

  async listSeries(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.contentSeries.findMany({
      where: { workspaceId },
      include: {
        strategy: { include: { channel: true } },
        _count: { select: { projects: true, planItems: true } }
      },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }]
    });
  }

  async createSeries(userId: string, input: CreateContentSeriesInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, [...contentOperatorRoles]);

    if (input.strategyId) {
      await this.requireStrategy(input.workspaceId, input.strategyId);
    }

    const existing = await this.prisma.contentSeries.findFirst({
      where: { workspaceId: input.workspaceId, name: input.name.trim() },
      select: { id: true }
    });
    if (existing) {
      throw new BadRequestException('A content series with this name already exists.');
    }

    const series = await this.prisma.contentSeries.create({
      data: {
        workspaceId: input.workspaceId,
        strategyId: input.strategyId,
        name: input.name.trim(),
        description: input.description?.trim(),
        defaultGoal: input.defaultGoal,
        cadence: input.cadence?.trim(),
        tags: normalizeStringList(input.tags)
      },
      include: {
        strategy: { include: { channel: true } },
        _count: { select: { projects: true, planItems: true } }
      }
    });

    await this.createAudit(userId, input.workspaceId, 'content_series.created', 'ContentSeries', series.id, {
      strategyId: series.strategyId,
      defaultGoal: series.defaultGoal
    });

    return series;
  }

  async updateSeries(userId: string, seriesId: string, input: UpdateContentSeriesInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, [...contentOperatorRoles]);
    await this.requireSeries(input.workspaceId, seriesId);

    if (input.strategyId) {
      await this.requireStrategy(input.workspaceId, input.strategyId);
    }

    if (input.name) {
      const duplicate = await this.prisma.contentSeries.findFirst({
        where: {
          workspaceId: input.workspaceId,
          name: input.name.trim(),
          NOT: { id: seriesId }
        },
        select: { id: true }
      });
      if (duplicate) {
        throw new BadRequestException('A content series with this name already exists.');
      }
    }

    const series = await this.prisma.contentSeries.update({
      where: { id: seriesId },
      data: {
        strategyId: input.strategyId,
        name: input.name?.trim(),
        description: input.description === undefined ? undefined : input.description?.trim() || null,
        defaultGoal: input.defaultGoal,
        status: input.status,
        cadence: input.cadence === undefined ? undefined : input.cadence?.trim() || null,
        tags: input.tags ? normalizeStringList(input.tags) : undefined
      },
      include: {
        strategy: { include: { channel: true } },
        _count: { select: { projects: true, planItems: true } }
      }
    });

    await this.createAudit(userId, input.workspaceId, 'content_series.updated', 'ContentSeries', series.id, {
      changedFields: Object.keys(input).filter((key) => key !== 'workspaceId')
    });

    return series;
  }

  async getInventory(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const now = new Date();
    const nextSevenDays = new Date(now);
    nextSevenDays.setDate(nextSevenDays.getDate() + 7);
    const nextFourteenDays = new Date(now);
    nextFourteenDays.setDate(nextFourteenDays.getDate() + 14);

    const [strategy, projects, upcomingPlanItems] = await Promise.all([
      this.prisma.contentStrategy.findFirst({
        where: { workspaceId, scopeKey: 'workspace' },
        include: { channel: true }
      }),
      this.prisma.contentProject.findMany({
        where: { workspaceId },
        include: {
          series: true,
          topic: true,
          publishPackages: {
            include: { jobs: { include: { channel: true } } },
            orderBy: { createdAt: 'desc' }
          }
        },
        orderBy: { updatedAt: 'desc' },
        take: 250
      }),
      this.prisma.contentPlanItem.findMany({
        where: {
          workspaceId,
          plannedFor: { gte: now, lte: nextFourteenDays },
          status: { in: ['proposed', 'confirmed', 'created'] }
        },
        include: { series: true, project: true },
        orderBy: { plannedFor: 'asc' },
        take: 42
      })
    ]);

    const stageCounts = { planning: 0, producing: 0, review: 0, ready: 0, scheduled: 0, published: 0 };
    const goalCounts = { reach: 0, trust: 0, identity: 0 };
    const seriesCounts = new Map<string, { id: string; name: string; count: number }>();

    for (const project of projects) {
      goalCounts[project.contentGoal] += 1;
      if (project.series) {
        const current = seriesCounts.get(project.series.id) ?? {
          id: project.series.id,
          name: project.series.name,
          count: 0
        };
        current.count += 1;
        seriesCounts.set(project.series.id, current);
      }

      const currentPackage = project.publishPackages.find((item) => item.status !== 'archived');
      const jobs = currentPackage?.jobs ?? [];
      if (isWorkReleaseComplete(jobs, requiredPublishPlatforms(currentPackage?.packageItems, project.topic.targetPlatforms))) {
        stageCounts.published += 1;
      } else if (jobs.some((job) => job.status === 'scheduled' || job.status === 'publishing')) {
        stageCounts.scheduled += 1;
      } else if (project.status === 'approved') {
        stageCounts.ready += 1;
      } else if (project.status === 'reviewing') {
        stageCounts.review += 1;
      } else if (project.status === 'generating' || project.status === 'editing') {
        stageCounts.producing += 1;
      } else {
        stageCounts.planning += 1;
      }
    }

    const cadence = strategy?.targetCadencePerWeek ?? 3;
    const inventoryCount = stageCounts.ready + stageCounts.scheduled;
    const coverageDays = Math.round((inventoryCount / cadence) * 70) / 10;
    const scheduledNextSevenDays = projects.filter((project) =>
      project.publishPackages.some((publishPackage) =>
        publishPackage.jobs.some(
          (job) =>
            job.status === 'scheduled' && job.scheduledFor >= now && job.scheduledFor <= nextSevenDays
        )
      )
    ).length;

    return {
      provider: 'content_inventory',
      generatedAt: now.toISOString(),
      strategy,
      totalWorks: projects.length,
      stageCounts,
      goalCounts,
      targetMix: readContentMix(strategy?.contentMix),
      actualMix: toPercentageMix(goalCounts),
      inventory: {
        count: inventoryCount,
        coverageDays,
        targetBufferDays: strategy?.inventoryBufferDays ?? 14,
        isBelowTarget: coverageDays < (strategy?.inventoryBufferDays ?? 14)
      },
      scheduledNextSevenDays,
      series: [...seriesCounts.values()].sort((left, right) => right.count - left.count),
      upcomingPlanItems
    };
  }

  async listPlans(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.contentPlan.findMany({
      where: { workspaceId },
      include: {
        strategy: { include: { channel: true } },
        items: {
          include: { series: true, project: true },
          orderBy: { plannedFor: 'asc' }
        }
      },
      orderBy: { createdAt: 'desc' },
      take: 20
    });
  }

  async generatePlan(userId: string, input: GenerateContentPlanInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, [...contentOperatorRoles]);
    const strategy = await this.requireStrategy(input.workspaceId, input.strategyId);

    if (input.agentProfileId) {
      const agent = await this.prisma.agentProfile.findFirst({
        where: { id: input.agentProfileId, workspaceId: input.workspaceId, status: { not: 'archived' } },
        select: { id: true }
      });
      if (!agent) {
        throw new NotFoundException('Agent profile not found.');
      }
    }

    const [activeSeries, channels] = await Promise.all([
      this.prisma.contentSeries.findMany({
        where: {
          workspaceId: input.workspaceId,
          status: 'active',
          OR: [{ strategyId: strategy.id }, { strategyId: null }]
        },
        orderBy: { updatedAt: 'desc' },
        take: 12
      }),
      this.prisma.channel.findMany({
        where: { workspaceId: input.workspaceId, authStatus: { not: 'disabled' } },
        select: { platform: true },
        orderBy: { createdAt: 'asc' },
        take: 8
      })
    ]);

    const periodStart = input.periodStart ? new Date(input.periodStart) : startOfToday();
    const periodEnd = new Date(periodStart);
    periodEnd.setDate(periodEnd.getDate() + 13);
    periodEnd.setHours(23, 59, 59, 999);
    const itemCount = Math.min(strategy.targetCadencePerWeek * 2, 42);
    const mix = readContentMix(strategy.contentMix);
    const goals = allocateContentGoals(itemCount, mix);
    const targetPlatforms = unique(channels.map((channel) => channel.platform)).slice(0, 4);
    const pillars = strategy.contentPillars.length > 0 ? strategy.contentPillars : [strategy.name];

    const plan = await this.prisma.contentPlan.create({
      data: {
        workspaceId: input.workspaceId,
        strategyId: strategy.id,
        agentProfileId: input.agentProfileId,
        title: input.title?.trim() || `${strategy.name} · ${formatDate(periodStart)} - ${formatDate(periodEnd)}`,
        periodStart,
        periodEnd,
        status: 'draft',
        summary: `围绕 ${strategy.positioning} 规划 ${itemCount} 个作品，保持 ${strategy.inventoryBufferDays} 天内容缓冲。`,
        mixSnapshot: mix as Prisma.InputJsonObject,
        source: {
          provider: input.agentProfileId ? 'agent_strategy_planner' : 'strategy_baseline',
          agentProfileId: input.agentProfileId ?? null,
          growthStage: strategy.growthStage
        },
        items: {
          create: goals.map((goal, index) => {
            const pillar = pillars[index % pillars.length] ?? strategy.name;
            const series = activeSeries[index % Math.max(activeSeries.length, 1)] ?? null;
            const plannedFor = distributeDate(periodStart, index, itemCount);
            return {
              workspaceId: input.workspaceId,
              seriesId: series?.id,
              goal,
              title: createPlanItemTitle(pillar, goal, index),
              brief: createPlanItemBrief(strategy, pillar, goal),
              rationale: createPlanItemRationale(strategy, goal),
              targetPlatforms,
              plannedFor,
              status: 'proposed' as const,
              metadata: {
                pillar,
                strategyId: strategy.id,
                strategyScopeKey: strategy.scopeKey,
                sequence: index + 1
              }
            };
          })
        }
      },
      include: {
        strategy: { include: { channel: true } },
        items: { include: { series: true, project: true }, orderBy: { plannedFor: 'asc' } }
      }
    });

    await this.createAudit(userId, input.workspaceId, 'content_plan.generated', 'ContentPlan', plan.id, {
      strategyId: strategy.id,
      agentProfileId: input.agentProfileId ?? null,
      itemCount,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString()
    });

    return plan;
  }

  async confirmPlan(userId: string, planId: string, input: ConfirmContentPlanInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, [...contentOperatorRoles]);
    const plan = await this.prisma.contentPlan.findFirst({
      where: { id: planId, workspaceId: input.workspaceId, status: { in: ['draft', 'confirmed'] } },
      include: { strategy: true, items: { include: { series: true } } }
    });

    if (!plan) {
      throw new NotFoundException('Content plan not found.');
    }

    const requestedItemIds = input.itemIds ? new Set(input.itemIds) : null;
    const selectedItems = plan.items.filter(
      (item) => item.status === 'proposed' && (!requestedItemIds || requestedItemIds.has(item.id))
    );
    if (requestedItemIds && selectedItems.length !== requestedItemIds.size) {
      throw new BadRequestException('One or more content plan items cannot be confirmed.');
    }
    if (selectedItems.length === 0) {
      throw new BadRequestException('No proposed content plan items are available to confirm.');
    }

    const createdProjects = await this.prisma.$transaction(async (tx) => {
      const projects = [];
      await tx.workspace.update({ where: { id: input.workspaceId }, data: { updatedAt: new Date() } });

      for (const item of selectedItems) {
        const claimed = await tx.contentPlanItem.updateMany({ where: { id: item.id, workspaceId: input.workspaceId, planId: plan.id, status: 'proposed', projectId: null }, data: { status: 'confirmed' } });
        if (!claimed.count) throw new ConflictException('This plan item was already confirmed. Refresh the existing works.');
        const metadata = item.metadata && typeof item.metadata === 'object' && !Array.isArray(item.metadata) ? item.metadata : {};
        const feedback = metadata.feedback && typeof metadata.feedback === 'object' && !Array.isArray(metadata.feedback) ? metadata.feedback : null;
        let targetSeriesId = item.seriesId;
        if (item.feedbackDecisionId) {
          const decision = await tx.feedbackDecision.findFirst({ where: { id: item.feedbackDecisionId, reviewId: plan.feedbackReviewId ?? '', review: { workspaceId: input.workspaceId } } });
          if (!decision || !feedback || feedback.decisionId !== decision.id) throw new ConflictException('Feedback proposal lineage is inconsistent.');
          const proposed = feedback.proposedSeries;
          if (proposed && typeof proposed === 'object' && !Array.isArray(proposed) && typeof proposed.name === 'string') {
            if (await tx.contentSeries.findUnique({ where: { workspaceId_name: { workspaceId: input.workspaceId, name: proposed.name } } })) throw new ConflictException('Proposed series name already exists. Prepare a new proposal with another name.');
            const series = await tx.contentSeries.create({ data: { workspaceId: input.workspaceId, strategyId: plan.strategyId, name: proposed.name, description: item.brief.slice(0, 1200), defaultGoal: item.goal, feedbackDecisionId: decision.id, tags: ['feedback'] } });
            targetSeriesId = series.id;
            const evidence = decision.evidence as Prisma.JsonObject;
            const inherited = evidence.productionDefaults;
            if (inherited && typeof inherited === 'object' && !Array.isArray(inherited) && typeof inherited.recipeId === 'string' && typeof inherited.recipeVersion === 'string') {
              await tx.productionDefault.create({ data: { workspaceId: input.workspaceId, seriesId: series.id, scopeKey: `series:${series.id}`, recipeId: inherited.recipeId, recipeVersion: inherited.recipeVersion, targetPlatforms: item.targetPlatforms } });
            }
            await tx.auditEvent.create({ data: { workspaceId: input.workspaceId, actorUserId: userId, action: 'content_series.created_from_feedback', entityType: 'ContentSeries', entityId: series.id, metadata: { planId: plan.id, reviewId: plan.feedbackReviewId, decisionId: decision.id, sourceProjectId: decision.projectId } } });
          }
        }
        if (targetSeriesId && !await tx.contentSeries.findFirst({ where: { id: targetSeriesId, workspaceId: input.workspaceId, status: 'active' } })) throw new ConflictException('The proposed target series is no longer active.');
        const topic = await tx.topic.create({
          data: {
            workspaceId: input.workspaceId,
            title: item.title,
            angle: item.brief.slice(0, 1200),
            category: item.series?.name ?? 'Content plan',
            sourceType: item.feedbackDecisionId ? 'feedback' : 'manual',
            feedbackDecisionId: item.feedbackDecisionId,
            sourceUrl: feedback && typeof feedback.sourceUrl === 'string' ? feedback.sourceUrl : undefined,
            sourceNote: item.feedbackDecisionId ? `Feedback review ${plan.feedbackReviewId}; decision ${item.feedbackDecisionId}; source work ${feedback?.sourceProjectId}. ${item.rationale}` : `Created from content plan ${plan.id}.`,
            targetPlatforms: item.targetPlatforms,
            status: 'planning'
          }
        });
        const project = await tx.contentProject.create({
          data: {
            workspaceId: input.workspaceId,
            topicId: topic.id,
            title: item.title,
            brief: item.brief,
            status: 'planning',
            agentProfileId: plan.agentProfileId,
            agentMode: plan.agentProfileId ? 'single_agent' : null,
            contentGoal: item.goal,
            seriesId: targetSeriesId,
            feedbackDecisionId: item.feedbackDecisionId,
            plannedFor: item.plannedFor,
            contentHypothesis: item.rationale,
            currentStage: 'brief',
            stageMetadata: {
              source: item.feedbackDecisionId ? 'feedback_plan' : 'content_plan',
              ...(feedback ? { feedback } : {}),
              contentPlanId: plan.id,
              contentPlanItemId: item.id,
              strategyId: plan.strategyId,
              stages: {
                brief: { status: 'active', updatedAt: new Date().toISOString() }
              }
            }
          }
        });
        await tx.contentPlanItem.update({
          where: { id: item.id },
          data: { projectId: project.id, seriesId: targetSeriesId, status: 'created' }
        });
        await tx.auditEvent.create({
          data: {
            workspaceId: input.workspaceId,
            actorUserId: userId,
            action: 'content_project.created_from_plan',
            entityType: 'ContentProject',
            entityId: project.id,
            metadata: { planId: plan.id, planItemId: item.id, topicId: topic.id, feedbackReviewId: plan.feedbackReviewId, feedbackDecisionId: item.feedbackDecisionId }
          }
        });
        projects.push(project);
      }

      await tx.contentPlan.update({
        where: { id: plan.id },
        data: { status: 'confirmed' }
      });
      await tx.auditEvent.create({
        data: {
          workspaceId: input.workspaceId,
          actorUserId: userId,
          action: 'content_plan.confirmed',
          entityType: 'ContentPlan',
          entityId: plan.id,
          metadata: { createdProjectIds: projects.map((project) => project.id) }
        }
      });

      return projects;
    }, { timeout: 20000 });

    const notification = await this.prisma.notification.create({
      data: {
        workspaceId: input.workspaceId,
        userId,
        type: 'content_plan.confirmed',
        title: '内容计划已进入作品库',
        body: `已从“${plan.title}”创建 ${createdProjects.length} 个作品。`,
        entityType: 'ContentPlan',
        entityId: plan.id,
        metadata: { createdProjectIds: createdProjects.map((project) => project.id) }
      }
    });
    await this.notificationDelivery.enqueueForNotification(notification);

    const confirmedPlan = await this.prisma.contentPlan.findUnique({
      where: { id: plan.id },
      include: {
        strategy: { include: { channel: true } },
        items: { include: { series: true, project: true }, orderBy: { plannedFor: 'asc' } }
      }
    });

    return { provider: 'content_plan_confirmation', plan: confirmedPlan, createdProjects };
  }

  async updateProjectOperations(
    userId: string,
    projectId: string,
    input: UpdateContentProjectOperationsInput
  ) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, [...contentOperatorRoles]);
    const project = await this.prisma.contentProject.findFirst({
      where: { id: projectId, workspaceId: input.workspaceId },
      select: { id: true, headRevisionId: true }
    });
    if (!project) {
      throw new NotFoundException('Content project not found.');
    }

    if (project.headRevisionId) throw new ConflictException('Versioned project decisions must use the project revision contract.');

    if (input.seriesId) {
      await this.requireSeries(input.workspaceId, input.seriesId);
    }

    const updated = await this.prisma.contentProject.update({
      where: { id: projectId },
      data: {
        contentGoal: input.contentGoal,
        seriesId: input.seriesId,
        plannedFor:
          input.plannedFor === undefined
            ? undefined
            : input.plannedFor === null
              ? null
              : new Date(input.plannedFor),
        contentHypothesis:
          input.contentHypothesis === undefined ? undefined : input.contentHypothesis?.trim() || null
      },
      include: {
        topic: true,
        series: true,
        planItem: true,
        variants: { include: { versions: true }, orderBy: { createdAt: 'asc' } },
        aiTaskRuns: { orderBy: { createdAt: 'desc' }, take: 10 },
        assets: { orderBy: { createdAt: 'desc' }, take: 20 }
      }
    });

    await this.createAudit(
      userId,
      input.workspaceId,
      'content_project.operations_updated',
      'ContentProject',
      projectId,
      { changedFields: Object.keys(input).filter((key) => key !== 'workspaceId') }
    );

    return updated;
  }

  async seriesizeProject(
    userId: string,
    projectId: string,
    input: SeriesizeContentProjectInput
  ) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, [...contentOperatorRoles]);
    const project = await this.prisma.contentProject.findFirst({
      where: { id: projectId, workspaceId: input.workspaceId },
      include: {
        topic: true,
        series: true,
        publishPackages: {
          include: { jobs: { include: { metricSnapshots: { orderBy: { snapshotAt: 'desc' }, take: 1 } } } }
        }
      }
    });
    if (!project) {
      throw new NotFoundException('Content project not found.');
    }

    const publishedJobs = project.publishPackages
      .flatMap((publishPackage) => publishPackage.jobs)
      .filter((job) => job.status === 'published' || Boolean(job.publishedAt || job.releaseUrl || job.externalId));
    const snapshots = publishedJobs.flatMap((job) => job.metricSnapshots);
    if (publishedJobs.length === 0 || snapshots.length === 0) {
      throw new BadRequestException('A published work with at least one metrics snapshot is required before seriesizing.');
    }

    let targetSeries = input.seriesId
      ? await this.requireSeries(input.workspaceId, input.seriesId)
      : null;
    if (!targetSeries) {
      const strategy = await this.prisma.contentStrategy.findFirst({
        where: { workspaceId: input.workspaceId, scopeKey: 'workspace' },
        select: { id: true }
      });
      const seriesName = input.seriesName?.trim() || `${project.title}系列`;
      targetSeries = await this.prisma.contentSeries.findFirst({
        where: { workspaceId: input.workspaceId, name: seriesName }
      });
      if (!targetSeries) {
        targetSeries = await this.prisma.contentSeries.create({
          data: {
            workspaceId: input.workspaceId,
            strategyId: strategy?.id,
            name: seriesName,
            description: input.description?.trim() || `由高表现作品“${project.title}”沉淀，用于持续复用已验证的选题和内容形式。`,
            defaultGoal: project.contentGoal,
            tags: project.topic.category ? [project.topic.category] : []
          }
        });
      }
    }

    const updatedProject = await this.prisma.contentProject.update({
      where: { id: project.id },
      data: { seriesId: targetSeries.id },
      include: {
        topic: true,
        series: true,
        planItem: true,
        variants: { include: { versions: true }, orderBy: { createdAt: 'asc' } },
        aiTaskRuns: { orderBy: { createdAt: 'desc' }, take: 10 },
        assets: { orderBy: { createdAt: 'desc' }, take: 20 }
      }
    });
    const totals = snapshots.reduce(
      (value, snapshot) => ({
        impressions: value.impressions + snapshot.impressions,
        engagements: value.engagements + snapshot.engagements
      }),
      { impressions: 0, engagements: 0 }
    );

    await this.createAudit(
      userId,
      input.workspaceId,
      'content_project.seriesized',
      'ContentProject',
      project.id,
      {
        seriesId: targetSeries.id,
        metricSnapshotCount: snapshots.length,
        impressions: totals.impressions,
        engagements: totals.engagements
      }
    );

    return {
      provider: 'content_seriesization',
      series: targetSeries,
      project: updatedProject,
      performance: {
        snapshotCount: snapshots.length,
        impressions: totals.impressions,
        engagements: totals.engagements,
        engagementRate: totals.impressions > 0 ? Number((totals.engagements / totals.impressions).toFixed(4)) : 0
      }
    };
  }

  private async requireChannel(workspaceId: string, channelId: string) {
    const channel = await this.prisma.channel.findFirst({ where: { id: channelId, workspaceId } });
    if (!channel) {
      throw new NotFoundException('Channel not found.');
    }
    return channel;
  }

  private async requireStrategy(workspaceId: string, strategyId: string) {
    const strategy = await this.prisma.contentStrategy.findFirst({
      where: { id: strategyId, workspaceId },
      include: { channel: true }
    });
    if (!strategy) {
      throw new NotFoundException('Content strategy not found.');
    }
    return strategy;
  }

  private async requireSeries(workspaceId: string, seriesId: string) {
    const series = await this.prisma.contentSeries.findFirst({ where: { id: seriesId, workspaceId } });
    if (!series) {
      throw new NotFoundException('Content series not found.');
    }
    return series;
  }

  private async createAudit(
    userId: string,
    workspaceId: string,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Prisma.InputJsonObject
  ) {
    return this.prisma.auditEvent.create({
      data: { workspaceId, actorUserId: userId, action, entityType, entityId, metadata }
    });
  }
}

function normalizeStringList(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function readContentMix(value: Prisma.JsonValue | null | undefined) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const reach = readPercentage(value.reach);
    const trust = readPercentage(value.trust);
    const identity = readPercentage(value.identity);
    if (reach + trust + identity === 100) {
      return { reach, trust, identity };
    }
  }
  return { reach: 40, trust: 30, identity: 30 };
}

function readPercentage(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100 ? value : 0;
}

function toPercentageMix(counts: Record<ContentGoal, number>) {
  const total = counts.reach + counts.trust + counts.identity;
  if (total === 0) {
    return { reach: 0, trust: 0, identity: 0 };
  }
  const reach = Math.round((counts.reach / total) * 100);
  const trust = Math.round((counts.trust / total) * 100);
  return { reach, trust, identity: 100 - reach - trust };
}

function allocateContentGoals(count: number, mix: Record<ContentGoal, number>) {
  const goals: ContentGoal[] = ['reach', 'trust', 'identity'];
  const allocations = goals.map((goal) => {
    const exact = (count * mix[goal]) / 100;
    return { goal, count: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = count - allocations.reduce((total, allocation) => total + allocation.count, 0);
  for (const allocation of [...allocations].sort((left, right) => right.remainder - left.remainder)) {
    if (remaining <= 0) break;
    allocation.count += 1;
    remaining -= 1;
  }

  const result: ContentGoal[] = [];
  while (result.length < count) {
    for (const allocation of allocations) {
      if (allocation.count > 0) {
        result.push(allocation.goal);
        allocation.count -= 1;
      }
    }
  }
  return result;
}

function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

function distributeDate(periodStart: Date, index: number, count: number) {
  const date = new Date(periodStart);
  date.setDate(date.getDate() + Math.floor((index * 14) / Math.max(count, 1)));
  date.setHours(10, 0, 0, 0);
  return date;
}

function formatDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function unique<T>(values: T[]) {
  return [...new Set(values)];
}

function createPlanItemTitle(pillar: string, goal: ContentGoal, index: number) {
  const suffix = {
    reach: '一个值得关注的新角度',
    trust: '方法、案例与实践复盘',
    identity: '我们长期坚持的判断'
  }[goal];
  return `${pillar}：${suffix} ${index + 1}`;
}

function createPlanItemBrief(
  strategy: { positioning: string; audience: string; audiencePromise: string },
  pillar: string,
  goal: ContentGoal
) {
  return `围绕“${pillar}”创作一条${goalLabel(goal)}内容。账号定位：${strategy.positioning}。目标受众：${strategy.audience}。需要兑现的关注承诺：${strategy.audiencePromise}。`;
}

function createPlanItemRationale(
  strategy: { growthStage: string; inventoryBufferDays: number },
  goal: ContentGoal
) {
  return `用于${goalLabel(goal)}，服务于 ${strategy.growthStage} 阶段，并帮助维持 ${strategy.inventoryBufferDays} 天内容库存。`;
}

function goalLabel(goal: ContentGoal) {
  return { reach: '拉新', trust: '建立信任', identity: '强化标签' }[goal];
}
