import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import {
  inferInspirationAutoTags,
  inferInspirationIntent,
  type CreateContentSourceMonitorInput,
  CreateInspirationItemInput,
  CreateTopicInput,
  CreateTopicFromCandidateInput,
  EvaluateTopicInput,
  ExtractTopicDraftInput,
  RunRecommendationInput,
  UpdateContentSourceMonitorInput
} from '@maxsocial/shared';

import { readFeedbackEvidence } from '../feedback/feedback-evidence.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

@Injectable()
export class RecommendationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async createInspirationItem(userId: string, input: CreateInspirationItemInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);

    const resolvedIntent = inferInspirationIntent({
      explicitIntent: input.intent,
      title: input.title,
      content: input.content,
      tags: input.tags,
      category: input.category,
      platform: input.platform
    });
    const tags = inferInspirationAutoTags({
      title: input.title,
      content: input.content,
      tags: input.tags,
      category: input.category,
      platform: input.platform,
      sourceUrl: input.sourceUrl,
      intent: resolvedIntent
    });

    const item = await this.prisma.inspirationItem.create({
      data: {
        workspaceId: input.workspaceId,
        sourceType: input.sourceType,
        sourceUrl: input.sourceUrl,
        platform: input.platform,
        authorName: input.authorName?.trim(),
        title: input.title.trim(),
        content: input.content.trim(),
        hook: input.hook?.trim(),
        category: input.category?.trim(),
        topic: input.topic?.trim(),
        tags,
        metricsSnapshot: { intent: resolvedIntent }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'inspiration.created',
        entityType: 'InspirationItem',
        entityId: item.id
      }
    });

    return item;
  }

  async updateInspirationIntent(
    userId: string,
    workspaceId: string,
    itemId: string,
    intent: 'replicate_subject' | 'deconstruct_style' | 'topic_source' | 'raw_broll'
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.inspirationItem.findFirst({ where: { id: itemId, workspaceId } });
      if (!existing) throw new NotFoundException('Inspiration not found.');
      const snapshot =
        existing.metricsSnapshot && typeof existing.metricsSnapshot === 'object' && !Array.isArray(existing.metricsSnapshot)
          ? (existing.metricsSnapshot as Record<string, unknown>)
          : {};
      const updated = await tx.inspirationItem.update({
        where: { id: itemId },
        data: {
          metricsSnapshot: {
            ...snapshot,
            intent
          }
        }
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'inspiration.intent_updated',
          entityType: 'InspirationItem',
          entityId: itemId,
          metadata: { intent }
        }
      });
      return updated;
    });
  }

  async batchAutoTagInspirations(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const items = await this.prisma.inspirationItem.findMany({
      where: { workspaceId, archivedAt: null },
      orderBy: { capturedAt: 'desc' }
    });

    let updatedCount = 0;
    const updatedItems = [];

    for (const item of items) {
      const snapshot =
        item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
          ? (item.metricsSnapshot as Record<string, unknown>)
          : {};
      const intent = inferInspirationIntent({
        explicitIntent: snapshot.intent,
        title: item.title,
        content: item.content,
        tags: item.tags,
        category: item.category,
        platform: item.platform ?? (typeof snapshot.platform === 'string' ? snapshot.platform : null)
      });
      const nextTags = inferInspirationAutoTags({
        title: item.title,
        content: item.content,
        tags: item.tags,
        category: item.category,
        platform: item.platform ?? (typeof snapshot.platform === 'string' ? snapshot.platform : null),
        sourceUrl: item.sourceUrl,
        intent
      });

      const intentChanged = snapshot.intent !== intent;
      const tagsChanged =
        nextTags.length !== item.tags.length ||
        nextTags.some((t, idx) => item.tags[idx] !== t);

      if (intentChanged || tagsChanged) {
        const saved = await this.prisma.inspirationItem.update({
          where: { id: item.id },
          data: {
            tags: nextTags,
            metricsSnapshot: {
              ...snapshot,
              intent
            }
          }
        });
        updatedItems.push(saved);
        updatedCount += 1;
      } else {
        updatedItems.push(item);
      }
    }

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'inspiration.batch_tagged',
        entityType: 'Workspace',
        entityId: workspaceId,
        metadata: { total: items.length, updatedCount }
      }
    });

    return { total: items.length, updatedCount, items: updatedItems };
  }

  async archiveInspiration(userId:string,workspaceId:string,itemId:string,input:{archived:boolean;expectedUpdatedAt:string}){
    await this.workspaceAccess.requireRole(userId,workspaceId,['owner','admin','editor','operator']);
    return this.prisma.$transaction(async tx=>{
      const existing=await tx.inspirationItem.findFirst({where:{id:itemId,workspaceId}});
      if(!existing)throw new NotFoundException('Inspiration not found.');
      if(Boolean(existing.archivedAt)===input.archived)return existing;
      const changed=await tx.inspirationItem.updateMany({where:{id:itemId,workspaceId,updatedAt:new Date(input.expectedUpdatedAt)},data:{archivedAt:input.archived?new Date():null}});
      if(!changed.count)throw new ConflictException('Inspiration changed. Refresh before archiving.');
      await tx.auditEvent.create({data:{workspaceId,actorUserId:userId,action:input.archived?'inspiration.archived':'inspiration.restored',entityType:'InspirationItem',entityId:itemId,metadata:{sourceRetained:true}}});
      return tx.inspirationItem.findUniqueOrThrow({where:{id:itemId}});
    });
  }

  async deleteInspiration(userId: string, workspaceId: string, itemId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.inspirationItem.findFirst({ where: { id: itemId, workspaceId } });
      if (!existing) throw new NotFoundException('Inspiration not found.');
      await tx.inspirationItem.delete({ where: { id: itemId } });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'inspiration.deleted',
          entityType: 'InspirationItem',
          entityId: itemId,
          metadata: {
            title: existing.title,
            sourceUrl: existing.sourceUrl ?? null,
            platform: existing.platform ?? null
          }
        }
      });
      return { ok: true as const, deletedId: itemId };
    });
  }

  async addInspirationSource(
    userId: string, workspaceId: string, itemId: string,
    input: { url: string; title: string; expectedUpdatedAt: string }
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.prisma.$transaction(async tx => {
      const where = { id: itemId, workspaceId, archivedAt: null };
      const item = await tx.inspirationItem.findFirst({ where });
      if (!item) throw new NotFoundException('Active inspiration not found.');

      const links: string[] = item.content.match(/https?:\/\/[^\s<>"，。；）)]+/g) ?? [];
      if (item.sourceUrl === input.url || links.includes(input.url)) return item;

      const content = `${item.content}\n\n${input.title}\n${input.url}`;
      if (content.length > 5000) throw new BadRequestException('This inspiration is full. Create a new one to save the source.');
      const changed = await tx.inspirationItem.updateMany({
        where: { ...where, content: item.content, updatedAt: new Date(input.expectedUpdatedAt) },
        data: { content }
      });
      if (!changed.count) throw new ConflictException('Inspiration changed. Reopen the drawer and try again.');
      await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'inspiration.source_added',
        entityType: 'InspirationItem', entityId: itemId
      } });
      return tx.inspirationItem.findUniqueOrThrow({ where: { id: itemId } });
    });
  }

  async listInspirationItems(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.inspirationItem.findMany({
      where: { workspaceId },
      orderBy: { capturedAt: 'desc' },
      take: 500
    });
  }

  async createContentSourceMonitor(userId: string, input: CreateContentSourceMonitorInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const monitor = await this.prisma.contentSourceMonitor.create({
      data: {
        workspaceId: input.workspaceId,
        name: input.name.trim(),
        kind: input.kind,
        sourceUrl: input.sourceUrl?.trim() || null,
        query: input.query?.trim() || null,
        platform: input.platform ?? null,
        status: input.status,
        settings: input.settings as Prisma.InputJsonObject | undefined
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'content_source_monitor.created',
        entityType: 'ContentSourceMonitor',
        entityId: monitor.id,
        metadata: {
          kind: monitor.kind,
          status: monitor.status,
          sourceUrlConfigured: Boolean(monitor.sourceUrl),
          queryConfigured: Boolean(monitor.query)
        }
      }
    });

    return monitor;
  }

  async listContentSourceMonitors(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.contentSourceMonitor.findMany({
      where: { workspaceId },
      orderBy: { updatedAt: 'desc' },
      take: 30
    });
  }

  async updateContentSourceMonitor(
    userId: string,
    workspaceId: string,
    monitorId: string,
    input: UpdateContentSourceMonitorInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    await this.requireContentSourceMonitor(workspaceId, monitorId);

    const monitor = await this.prisma.contentSourceMonitor.update({
      where: { id: monitorId },
      data: {
        name: input.name?.trim(),
        status: input.status,
        sourceUrl:
          input.sourceUrl === undefined ? undefined : input.sourceUrl === null ? null : input.sourceUrl.trim(),
        query: input.query === undefined ? undefined : input.query === null ? null : input.query.trim(),
        platform: input.platform === undefined ? undefined : input.platform,
        settings:
          input.settings === undefined
            ? undefined
            : input.settings === null
              ? Prisma.JsonNull
              : (input.settings as Prisma.InputJsonObject)
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'content_source_monitor.updated',
        entityType: 'ContentSourceMonitor',
        entityId: monitor.id,
        metadata: {
          status: monitor.status,
          statusChanged: input.status !== undefined,
          sourceChanged: input.sourceUrl !== undefined || input.query !== undefined
        }
      }
    });

    return monitor;
  }

  async runContentSourceMonitor(userId: string, workspaceId: string, monitorId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const monitor = await this.requireContentSourceMonitor(workspaceId, monitorId);

    if (monitor.status !== 'enabled') {
      throw new BadRequestException('Paused source monitors must be enabled before running.');
    }

    const content = createMonitorInspirationContent(monitor);
    const inspiration = await this.prisma.inspirationItem.create({
      data: {
        workspaceId,
        sourceType: monitor.sourceUrl ? 'url' : 'note',
        sourceUrl: monitor.sourceUrl,
        platform: monitor.platform,
        title: `Source monitor: ${monitor.name}`,
        content,
        hook: createMonitorHook(monitor),
        category: 'Source Monitor',
        topic: monitor.query,
        tags: ['source-monitor', monitor.kind]
      }
    });

    const updatedMonitor = await this.prisma.contentSourceMonitor.update({
      where: { id: monitor.id },
      data: {
        lastRunAt: new Date(),
        lastRunStatus: 'completed',
        lastRunMessage: 'Created one reviewable inspiration item from the controlled source monitor run.',
        lastInspirationItemId: inspiration.id,
        runCount: { increment: 1 }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'content_source_monitor.run_completed',
        entityType: 'ContentSourceMonitor',
        entityId: monitor.id,
        metadata: {
          inspirationItemId: inspiration.id,
          kind: monitor.kind,
          sourceUrlConfigured: Boolean(monitor.sourceUrl),
          queryConfigured: Boolean(monitor.query),
          automaticRecommendation: false
        }
      }
    });

    return {
      provider: 'content_source_monitor_run',
      mode: 'manual_run_once',
      monitor: updatedMonitor,
      inspirationItem: inspiration,
      guardrails: [
        'This run created inspiration only; it did not run recommendations automatically.',
        'Review, validation, publish package, and audit gates remain unchanged.',
        'No external provider credentials or browser automation were used.'
      ]
    };
  }

  async runRecommendation(userId: string, input: RunRecommendationInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);

    const inspirationItems = await this.prisma.inspirationItem.findMany({
      where: {
        workspaceId: input.workspaceId,
        archivedAt:null,
        ...(input.inspirationItemIds.length > 0 ? { id: { in: input.inspirationItemIds } } : {})
      },
      orderBy: { capturedAt: 'desc' },
      take: input.inspirationItemIds.length > 0 ? input.inspirationItemIds.length : 5
    });

    const run = await this.prisma.recommendationRun.create({
      data: {
        workspaceId: input.workspaceId,
        input: input as unknown as Prisma.InputJsonObject,
        provider: 'test-provider',
        model: 'deterministic-topic-v1',
        status: 'running',
        retrievedInspirationIds: inspirationItems.map((item) => item.id),
        startedAt: new Date()
      }
    });

    const candidates = buildTopicCandidates(input.query, inspirationItems, input.feedbackSeed);

    const completedRun = await this.prisma.recommendationRun.update({
      where: { id: run.id },
      data: {
        status: 'completed',
        completedAt: new Date(),
        cost: new Prisma.Decimal(0),
        topicCandidates: {
          create: candidates.map((candidate) => ({
            workspaceId: input.workspaceId,
            title: candidate.title,
            angle: candidate.angle,
            hook: candidate.hook,
            category: candidate.category,
            score: candidate.score,
            sourceInspirationIds: candidate.sourceInspirationIds
          }))
        }
      },
      include: { topicCandidates: true }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'recommendation.completed',
        entityType: 'RecommendationRun',
        entityId: completedRun.id,
        metadata: {
          candidateCount: completedRun.topicCandidates.length,
          feedbackSeedSource: input.feedbackSeed?.source ?? null,
          feedbackActionCount: input.feedbackSeed?.actions.length ?? 0
        }
      }
    });

    return completedRun;
  }

  private async requireContentSourceMonitor(workspaceId: string, monitorId: string) {
    const monitor = await this.prisma.contentSourceMonitor.findFirst({
      where: { id: monitorId, workspaceId }
    });

    if (!monitor) {
      throw new NotFoundException('Content source monitor not found.');
    }

    return monitor;
  }

  async listRecommendationRuns(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.recommendationRun.findMany({
      where: { workspaceId },
      include: { topicCandidates: true },
      orderBy: { createdAt: 'desc' },
      take: 20
    });
  }

  async archiveRecommendationRun(userId: string, workspaceId: string, runId: string, archived: boolean) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.prisma.$transaction(async tx => {
      const where = { id: runId, workspaceId };
      const run = await tx.recommendationRun.findFirst({ where, include: { topicCandidates: true } });
      if (!run) throw new NotFoundException('Research task not found.');
      if (run.status !== 'completed' && run.status !== 'failed') {
        throw new ConflictException('Only finished research tasks can be archived.');
      }
      const input = run.input && typeof run.input === 'object' && !Array.isArray(run.input) ? run.input : {};
      if (Boolean(input.researchArchivedAt) === archived) return run;
      const changed = await tx.recommendationRun.updateMany({
        where: { ...where, updatedAt: run.updatedAt },
        data: { input: { ...input, researchArchivedAt: archived ? new Date().toISOString() : null } }
      });
      if (!changed.count) throw new ConflictException('Research task changed. Refresh and try again.');
      await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, entityType: 'RecommendationRun', entityId: runId,
        action: archived ? 'recommendation.archived' : 'recommendation.restored'
      } });
      return tx.recommendationRun.findUniqueOrThrow({ where: { id: runId }, include: { topicCandidates: true } });
    });
  }

  async saveCandidateInspiration(userId: string, workspaceId: string, candidateId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.prisma.$transaction(async tx => {
      const candidate = await tx.topicCandidate.findFirst({
        where: { id: candidateId, workspaceId, recommendationRun: { status: 'completed' } }
      });
      if (!candidate) throw new NotFoundException('Research result not found.');

      const tag = `research:${candidate.id}`;
      const existing = await tx.inspirationItem.findFirst({ where: { workspaceId, tags: { has: tag } } });
      if (existing) {
        if (existing.archivedAt) throw new ConflictException('Restore the saved inspiration before using this result.');
        return existing;
      }

      const sources = await tx.inspirationItem.findMany({
        where: { workspaceId, id: { in: candidate.sourceInspirationIds } },
        select: { sourceUrl: true }
      });
      const links = [...new Set(sources.flatMap(source => source.sourceUrl ? [source.sourceUrl] : []))];
      const item = await tx.inspirationItem.create({ data: {
        workspaceId, sourceType: 'note', title: candidate.title,
        content: [candidate.angle, candidate.hook, ...links].filter(Boolean).join('\n\n'),
        tags: ['research-candidate', tag],
        metricsSnapshot: {
          recommendationRunId: candidate.recommendationRunId, candidateId,
          sourceInspirationIds: candidate.sourceInspirationIds
        }
      } });
      await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'inspiration.research_saved',
        entityType: 'InspirationItem', entityId: item.id
      } });
      return item;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async createTopic(userId: string, input: CreateTopicInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);

    const topic = await this.prisma.topic.create({
      data: {
        workspaceId: input.workspaceId,
        title: input.title.trim(),
        angle: input.angle?.trim() || null,
        category: input.category?.trim() || 'Manual',
        sourceType: input.sourceType,
        sourceUrl: input.sourceUrl?.trim() || null,
        sourceNote: input.sourceNote?.trim() || input.hook?.trim() || null,
        targetPlatforms: input.targetPlatforms,
        status: 'idea'
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'topic.created',
        entityType: 'Topic',
        entityId: topic.id,
        metadata: {
          source: 'manual',
          sourceType: input.sourceType,
          sourceUrlConfigured: Boolean(input.sourceUrl?.trim()),
          targetPlatforms: input.targetPlatforms,
          hookConfigured: Boolean(input.hook?.trim())
        }
      }
    });

    return topic;
  }

  async extractTopicDraft(userId: string, workspaceId: string, input: ExtractTopicDraftInput) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    if (input.workspaceId !== workspaceId) {
      throw new BadRequestException('Workspace id does not match the topic draft extraction route.');
    }

    return createTopicDraft(input.rawInput, input.category);
  }

  async evaluateTopic(userId: string, workspaceId: string, topicId: string, input: EvaluateTopicInput) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    if (input.workspaceId !== workspaceId) {
      throw new BadRequestException('Workspace id does not match the topic evaluation route.');
    }

    const topic = await this.prisma.topic.findFirst({
      where: { id: topicId, workspaceId }
    });

    if (!topic) {
      throw new NotFoundException('Topic not found.');
    }

    const evaluation = createTopicEvaluation(topic, input.note);
    const updated = await this.prisma.topic.update({
      where: { id: topic.id },
      data: {
        evaluation: evaluation as Prisma.InputJsonObject,
        evaluatedAt: new Date()
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'topic.evaluated',
        entityType: 'Topic',
        entityId: topic.id,
        metadata: {
          valueLevel: evaluation.value.level,
          recommendedPlatforms: evaluation.recommendedPlatforms,
          sourceType: topic.sourceType
        }
      }
    });

    return updated;
  }

  async getTopicPerformance(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const snapshots = await this.prisma.publishMetricSnapshot.findMany({
      where: { workspaceId },
      include: {
        publishJob: {
          include: {
            publishPackage: {
              include: {
                project: {
                  include: {
                    topic: true,
                    series: true
                  }
                }
              }
            },
            channel: true
          }
        }
      },
      orderBy: { snapshotAt: 'desc' },
      take: 100
    });

    const latestByJob = new Map<string, (typeof snapshots)[number]>();
    for (const snapshot of snapshots) {
      if (!latestByJob.has(snapshot.publishJobId)) {
        latestByJob.set(snapshot.publishJobId, snapshot);
      }
    }

    const topics = rollUpTopicPerformance([...latestByJob.values()])
      .map(toTopicPerformanceSummary)
      .sort((left, right) => right.totals.engagements - left.totals.engagements);

    return {
      provider: 'manual_topic_performance',
      source: 'publish_metric_snapshots',
      topicCount: topics.length,
      trackedPublishJobCount: [...latestByJob.values()].length,
      topics
    };
  }

  async getWeeklyReview(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const windowEnd = new Date();
    const windowStart = new Date(windowEnd);
    windowStart.setDate(windowStart.getDate() - 7);

    const evidence = await readFeedbackEvidence(this.prisma, workspaceId, windowStart, windowEnd);
    const metricIds = evidence.candidates.filter((entry) => entry.evidence.action !== 'hold').flatMap((entry) => entry.evidence.metricSnapshotIds);
    const snapshots = await this.prisma.publishMetricSnapshot.findMany({
      where: { id: { in: metricIds }, workspaceId },
      include: {
        publishJob: {
          include: {
            publishPackage: {
              include: {
                project: {
                  include: {
                    topic: true,
                    series: true
                  }
                }
              }
            },
            channel: true
          }
        }
      },
      orderBy: [{ snapshotAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]
    });

    const latestByJob = new Map<string, (typeof snapshots)[number]>();
    for (const snapshot of snapshots) {
      if (!latestByJob.has(snapshot.publishJobId)) {
        latestByJob.set(snapshot.publishJobId, snapshot);
      }
    }

    const latestSnapshots = [...latestByJob.values()];
    const topics = rollUpTopicPerformance(latestSnapshots)
      .map(toTopicPerformanceSummary)
      .sort((left, right) => right.totals.engagements - left.totals.engagements);
    const totals = sumMetricTotals(latestSnapshots);
    const engagementRate = calculateRate(totals.engagements, totals.impressions);
    const winningTopics = topics.filter((topic) => topic.engagementRate >= 0.08).slice(0, 3);
    const attentionTopics = topics
      .filter((topic) => topic.engagementRate < 0.03 || topic.totals.impressions === 0)
      .sort((left, right) => left.engagementRate - right.engagementRate)
      .slice(0, 3);

    return {
      provider: 'manual_weekly_review',
      source: 'publish_metric_snapshots',
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      trackedPublishJobCount: latestSnapshots.length,
      topicCount: topics.length,
      totals,
      engagementRate,
      summary: createWeeklyReviewSummary(topics, totals, engagementRate),
      winningTopics,
      attentionTopics,
      recommendedActions: createWeeklyReviewActions(topics, totals, engagementRate),
      operatingActions: createWeeklyOperatingActions(topics)
    };
  }

  async getDistributionPerformance(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const snapshots = await this.listPerformanceSnapshots(workspaceId);

    const latestSnapshots = getLatestSnapshotsByJob(snapshots);
    const platforms = rollUpPlatformPerformance(latestSnapshots)
      .map(toPlatformPerformanceSummary)
      .sort((left, right) => right.totals.engagements - left.totals.engagements);
    const channels = rollUpChannelPerformance(latestSnapshots)
      .map(toChannelPerformanceSummary)
      .sort((left, right) => right.totals.engagements - left.totals.engagements);

    return {
      provider: 'manual_distribution_performance',
      source: 'publish_metric_snapshots',
      trackedPublishJobCount: latestSnapshots.length,
      platformCount: platforms.length,
      channelCount: channels.length,
      platforms,
      channels
    };
  }

  async getDistributionExperiments(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const snapshots = await this.listPerformanceSnapshots(workspaceId);
    const latestSnapshots = getLatestSnapshotsByJob(snapshots);
    const platforms = rollUpPlatformPerformance(latestSnapshots)
      .map(toPlatformPerformanceSummary)
      .sort((left, right) => right.totals.engagements - left.totals.engagements);
    const channels = rollUpChannelPerformance(latestSnapshots)
      .map(toChannelPerformanceSummary)
      .sort((left, right) => right.totals.engagements - left.totals.engagements);
    const channelExperiments = channels.slice(0, 4).map(createChannelExperiment);
    const platformExperiments = platforms.slice(0, 4).map(createPlatformExperiment);
    const experiments = [...channelExperiments, ...platformExperiments].slice(0, 6);

    return {
      provider: 'manual_distribution_experiments',
      source: 'distribution_performance',
      trackedPublishJobCount: latestSnapshots.length,
      experimentCount: experiments.length,
      summary:
        experiments.length > 0
          ? `Generated ${experiments.length} channel-specific style and posting-time experiment(s) from tracked distribution signals.`
          : 'No tracked distribution metrics are available yet.',
      recommendedActions: experiments.map((experiment) => experiment.feedbackAction),
      experiments
    };
  }

  private listPerformanceSnapshots(workspaceId: string) {
    return this.prisma.publishMetricSnapshot.findMany({
      where: { workspaceId },
      include: {
        publishJob: {
          include: {
            publishPackage: {
              include: {
                project: {
                  include: {
                    topic: true,
                    series: true
                  }
                }
              }
            },
            channel: true
          }
        }
      },
      orderBy: { snapshotAt: 'desc' },
      take: 100
    });
  }

  async createTopicFromCandidate(userId: string, input: CreateTopicFromCandidateInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);

    const candidate = await this.prisma.topicCandidate.findFirst({
      where: {
        id: input.candidateId,
        workspaceId: input.workspaceId
      }
    });

    if (!candidate) {
      throw new NotFoundException('Topic candidate not found.');
    }

    if (candidate.createdTopicId) {
      return this.prisma.topic.findUniqueOrThrow({
        where: { id: candidate.createdTopicId }
      });
    }

    const topic = await this.prisma.$transaction(async (tx) => {
      const created = await tx.topic.create({
        data: {
          workspaceId: input.workspaceId,
          title: candidate.title,
          angle: candidate.angle,
          category: candidate.category,
          sourceType: 'trend_radar',
          sourceNote: candidate.hook,
          status: 'idea'
        }
      });

      await tx.topicCandidate.update({
        where: { id: candidate.id },
        data: { createdTopicId: created.id }
      });

      return created;
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'topic.created_from_candidate',
        entityType: 'Topic',
        entityId: topic.id,
        metadata: { candidateId: candidate.id }
      }
    });

    return topic;
  }

  async listTopics(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.topic.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 50
    });
  }
}

type InspirationSeed = {
  id: string;
  title: string;
  hook: string | null;
  category: string | null;
  content: string;
};

type TopicPerformanceAccumulator = {
  topic: {
    id: string;
    title: string;
    angle: string | null;
    category: string | null;
  };
  projectIds: Set<string>;
  projects: Map<string, {
    id: string;
    title: string;
    contentGoal: 'reach' | 'trust' | 'identity';
    series: { id: string; name: string } | null;
  }>;
  publishJobCount: number;
  snapshotCount: number;
  totals: {
    impressions: number;
    engagements: number;
    clicks: number;
    shares: number;
    comments: number;
    saves: number;
  };
  latestSnapshotAt: Date;
  topPublishJobs: Array<{
    publishJobId: string;
    publishPackageTitle: string;
    channelPlatform: string | null;
    impressions: number;
    engagements: number;
    engagementRate: number;
    snapshotAt: string;
  }>;
};

type MetricTotals = {
  impressions: number;
  engagements: number;
  clicks: number;
  shares: number;
  comments: number;
  saves: number;
};

type PlatformPerformanceAccumulator = {
  platform: string;
  publishJobIds: Set<string>;
  snapshotCount: number;
  totals: MetricTotals;
  latestSnapshotAt: Date;
  publishHours: number[];
};

type ChannelPerformanceAccumulator = {
  channel: {
    id: string;
    platform: string;
    accountName: string;
    accountHandle: string | null;
  };
  publishJobIds: Set<string>;
  snapshotCount: number;
  totals: MetricTotals;
  latestSnapshotAt: Date;
  publishHours: number[];
};

type PublishMetricSnapshotForPerformance = Prisma.PublishMetricSnapshotGetPayload<{
  include: {
    publishJob: {
      include: {
        publishPackage: {
          include: {
            project: {
              include: {
                topic: true;
                series: true;
              };
            };
          };
        };
        channel: true;
      };
    };
  };
}>;

function buildTopicCandidates(
  query: string,
  inspirationItems: InspirationSeed[],
  feedbackSeed?: RunRecommendationInput['feedbackSeed']
) {
  const seeds =
    inspirationItems.length > 0
      ? inspirationItems
      : [
          {
            id: 'manual-query',
            title: query,
            hook: null,
            category: 'General',
            content: query
          }
        ];
  const feedbackActions = feedbackSeed?.actions ?? [];

  return seeds.slice(0, 3).map((item, index) => {
    const category = item.category || 'Content Strategy';
    const feedbackAction = feedbackActions[index % Math.max(feedbackActions.length, 1)];
    const title = compactTitle(
      feedbackAction ? `${query}: ${summarizeFeedbackAction(feedbackAction)}` : `${query}: ${item.title}`
    );
    const hook = item.hook || firstSentence(item.content) || `A practical angle on ${query}`;

    return {
      title,
      angle: feedbackAction
        ? `Use ${formatFeedbackSource(feedbackSeed?.source)} feedback to make ${query} concrete: ${feedbackAction}`
        : `Use ${category.toLowerCase()} examples to make ${query} concrete for the target channel.`,
      hook: feedbackAction ? `Performance feedback: ${summarizeFeedbackAction(feedbackAction)}` : hook,
      category,
      score: Math.max(70, 96 - index * 8),
      sourceInspirationIds: item.id === 'manual-query' ? [] : [item.id]
    };
  });
}

function summarizeFeedbackAction(input: string) {
  return compactTitle(firstSentence(input) || input).slice(0, 120);
}

function formatFeedbackSource(source: NonNullable<RunRecommendationInput['feedbackSeed']>['source'] | undefined) {
  if (source === 'distribution_performance') {
    return 'distribution performance';
  }

  if (source === 'topic_performance') {
    return 'topic performance';
  }

  return 'weekly review';
}

function compactTitle(input: string): string {
  return input.replace(/\s+/g, ' ').trim().slice(0, 160);
}

function firstSentence(input: string): string {
  return input
    .split(/[.!?\n。！？]/)
    .map((part) => part.trim())
    .find(Boolean) ?? '';
}

function createTopicPerformanceAccumulator(
  topic: TopicPerformanceAccumulator['topic'],
  projectId: string,
  latestSnapshotAt: Date
): TopicPerformanceAccumulator {
  return {
    topic,
    projectIds: new Set([projectId]),
    projects: new Map(),
    publishJobCount: 0,
    snapshotCount: 0,
    totals: {
      impressions: 0,
      engagements: 0,
      clicks: 0,
      shares: 0,
      comments: 0,
      saves: 0
    },
    latestSnapshotAt,
    topPublishJobs: []
  };
}

function createEmptyTotals(): MetricTotals {
  return {
    impressions: 0,
    engagements: 0,
    clicks: 0,
    shares: 0,
    comments: 0,
    saves: 0
  };
}

function getLatestSnapshotsByJob(snapshots: PublishMetricSnapshotForPerformance[]) {
  const latestByJob = new Map<string, PublishMetricSnapshotForPerformance>();

  for (const snapshot of snapshots) {
    if (!latestByJob.has(snapshot.publishJobId)) {
      latestByJob.set(snapshot.publishJobId, snapshot);
    }
  }

  return [...latestByJob.values()];
}

function rollUpTopicPerformance(snapshots: PublishMetricSnapshotForPerformance[]) {
  const topicSummaries = new Map<string, TopicPerformanceAccumulator>();

  for (const snapshot of snapshots) {
    const project = snapshot.publishJob.publishPackage.project;
    if (!project) continue;
    const topic = project.topic;
    const existing =
      topicSummaries.get(topic.id) ??
      createTopicPerformanceAccumulator(topic, project.id, snapshot.snapshotAt);

    applySnapshotToTopicAccumulator(existing, snapshot);
    topicSummaries.set(topic.id, existing);
  }

  return [...topicSummaries.values()];
}

function applySnapshotToTopicAccumulator(
  accumulator: TopicPerformanceAccumulator,
  snapshot: PublishMetricSnapshotForPerformance
) {
  const project = snapshot.publishJob.publishPackage.project;

  if (!project) return;
  accumulator.projectIds.add(project.id);
  accumulator.projects.set(project.id, {
    id: project.id,
    title: project.title,
    contentGoal: project.contentGoal,
    series: project.series ? { id: project.series.id, name: project.series.name } : null
  });
  accumulator.publishJobCount += 1;
  accumulator.snapshotCount += 1;
  accumulator.totals.impressions += snapshot.impressions;
  accumulator.totals.engagements += snapshot.engagements;
  accumulator.totals.clicks += snapshot.clicks;
  accumulator.totals.shares += snapshot.shares;
  accumulator.totals.comments += snapshot.comments;
  accumulator.totals.saves += snapshot.saves;
  accumulator.latestSnapshotAt =
    snapshot.snapshotAt > accumulator.latestSnapshotAt ? snapshot.snapshotAt : accumulator.latestSnapshotAt;
  accumulator.topPublishJobs.push({
    publishJobId: snapshot.publishJobId,
    publishPackageTitle: snapshot.publishJob.publishPackage.title,
    channelPlatform: snapshot.publishJob.channel?.platform ?? null,
    impressions: snapshot.impressions,
    engagements: snapshot.engagements,
    engagementRate: calculateRate(snapshot.engagements, snapshot.impressions),
    snapshotAt: snapshot.snapshotAt.toISOString()
  });
}

function rollUpPlatformPerformance(snapshots: PublishMetricSnapshotForPerformance[]) {
  const platformSummaries = new Map<string, PlatformPerformanceAccumulator>();

  for (const snapshot of snapshots) {
    const platforms = getSnapshotPlatforms(snapshot);

    for (const platform of platforms) {
      const existing =
        platformSummaries.get(platform) ??
        {
          platform,
          publishJobIds: new Set<string>(),
          snapshotCount: 0,
          totals: createEmptyTotals(),
          latestSnapshotAt: snapshot.snapshotAt,
          publishHours: []
        };

      applySnapshotTotals(existing, snapshot);
      platformSummaries.set(platform, existing);
    }
  }

  return [...platformSummaries.values()];
}

function rollUpChannelPerformance(snapshots: PublishMetricSnapshotForPerformance[]) {
  const channelSummaries = new Map<string, ChannelPerformanceAccumulator>();

  for (const snapshot of snapshots) {
    const channel = snapshot.publishJob.channel;
    if (!channel) {
      continue;
    }

    const existing =
      channelSummaries.get(channel.id) ??
      {
        channel: {
          id: channel.id,
          platform: channel.platform,
          accountName: channel.accountName,
          accountHandle: channel.accountHandle
        },
        publishJobIds: new Set<string>(),
        snapshotCount: 0,
        totals: createEmptyTotals(),
        latestSnapshotAt: snapshot.snapshotAt,
        publishHours: []
      };

    applySnapshotTotals(existing, snapshot);
    channelSummaries.set(channel.id, existing);
  }

  return [...channelSummaries.values()];
}

function applySnapshotTotals(
  accumulator: PlatformPerformanceAccumulator | ChannelPerformanceAccumulator,
  snapshot: PublishMetricSnapshotForPerformance
) {
  accumulator.publishJobIds.add(snapshot.publishJobId);
  accumulator.snapshotCount += 1;
  accumulator.totals.impressions += snapshot.impressions;
  accumulator.totals.engagements += snapshot.engagements;
  accumulator.totals.clicks += snapshot.clicks;
  accumulator.totals.shares += snapshot.shares;
  accumulator.totals.comments += snapshot.comments;
  accumulator.totals.saves += snapshot.saves;
  accumulator.latestSnapshotAt =
    snapshot.snapshotAt > accumulator.latestSnapshotAt ? snapshot.snapshotAt : accumulator.latestSnapshotAt;
  accumulator.publishHours.push(getPublishHour(snapshot));
}

function toPlatformPerformanceSummary(accumulator: PlatformPerformanceAccumulator) {
  const engagementRate = calculateRate(accumulator.totals.engagements, accumulator.totals.impressions);

  return {
    platform: accumulator.platform,
    publishJobCount: accumulator.publishJobIds.size,
    snapshotCount: accumulator.snapshotCount,
    totals: accumulator.totals,
    engagementRate,
    latestSnapshotAt: accumulator.latestSnapshotAt.toISOString(),
    suggestedPostingHour: getRepresentativeHour(accumulator.publishHours),
    recommendationSeed: createDistributionRecommendationSeed(accumulator.platform, engagementRate)
  };
}

function toChannelPerformanceSummary(accumulator: ChannelPerformanceAccumulator) {
  const engagementRate = calculateRate(accumulator.totals.engagements, accumulator.totals.impressions);

  return {
    channel: accumulator.channel,
    publishJobCount: accumulator.publishJobIds.size,
    snapshotCount: accumulator.snapshotCount,
    totals: accumulator.totals,
    engagementRate,
    latestSnapshotAt: accumulator.latestSnapshotAt.toISOString(),
    suggestedPostingHour: getRepresentativeHour(accumulator.publishHours),
    recommendationSeed: createDistributionRecommendationSeed(accumulator.channel.accountName, engagementRate)
  };
}

function createChannelExperiment(summary: ReturnType<typeof toChannelPerformanceSummary>) {
  const label = summary.channel.accountName;
  const postingWindow = formatPostingWindow(summary.suggestedPostingHour);

  return {
    id: `channel:${summary.channel.id}`,
    scope: 'channel' as const,
    platform: summary.channel.platform,
    channel: summary.channel,
    confidence: getExperimentConfidence(summary.snapshotCount, summary.totals.impressions),
    engagementRate: summary.engagementRate,
    totals: summary.totals,
    styleExperiment: createStyleExperiment(label, summary.channel.platform, summary.engagementRate),
    postingTimeExperiment: createPostingTimeExperiment(label, postingWindow, summary.engagementRate),
    recommendationSeed: summary.recommendationSeed,
    feedbackAction: `For ${label}, ${createStyleExperiment(
      label,
      summary.channel.platform,
      summary.engagementRate
    )} ${createPostingTimeExperiment(label, postingWindow, summary.engagementRate)}`
  };
}

function createPlatformExperiment(summary: ReturnType<typeof toPlatformPerformanceSummary>) {
  const label = summary.platform;
  const postingWindow = formatPostingWindow(summary.suggestedPostingHour);

  return {
    id: `platform:${summary.platform}`,
    scope: 'platform' as const,
    platform: summary.platform,
    channel: null,
    confidence: getExperimentConfidence(summary.snapshotCount, summary.totals.impressions),
    engagementRate: summary.engagementRate,
    totals: summary.totals,
    styleExperiment: createStyleExperiment(label, summary.platform, summary.engagementRate),
    postingTimeExperiment: createPostingTimeExperiment(label, postingWindow, summary.engagementRate),
    recommendationSeed: summary.recommendationSeed,
    feedbackAction: `For ${label}, ${createStyleExperiment(
      label,
      summary.platform,
      summary.engagementRate
    )} ${createPostingTimeExperiment(label, postingWindow, summary.engagementRate)}`
  };
}

function createStyleExperiment(label: string, platform: string, engagementRate: number) {
  const platformCue = platformLabel(platform);

  if (engagementRate >= 0.08) {
    return `repeat the strongest ${platformCue} angle with a proof-led hook, tighter opening line, and one explicit save/share prompt.`;
  }

  if (engagementRate >= 0.03) {
    return `run two ${platformCue} hook variants for ${label}: one pain-point opener and one outcome-led opener.`;
  }

  return `test a narrower ${platformCue} audience promise for ${label}, then shorten the body before scaling cadence.`;
}

function createPostingTimeExperiment(label: string, postingWindow: string, engagementRate: number) {
  if (engagementRate >= 0.08) {
    return `Repeat the next post around ${postingWindow} and compare the first 24 hours against this baseline.`;
  }

  if (engagementRate >= 0.03) {
    return `Test ${postingWindow} against one adjacent time window before increasing frequency.`;
  }

  return `Move the next ${label} test away from ${postingWindow} and record whether reach improves.`;
}

function getExperimentConfidence(snapshotCount: number, impressions: number) {
  if (snapshotCount >= 3 && impressions >= 1000) {
    return 'directional';
  }

  return 'early_signal';
}

function getPublishHour(snapshot: PublishMetricSnapshotForPerformance) {
  const publishTime = snapshot.publishJob.publishedAt ?? snapshot.publishJob.scheduledFor ?? snapshot.snapshotAt;
  return publishTime.getHours();
}

function getRepresentativeHour(hours: number[]) {
  if (hours.length === 0) {
    return 9;
  }

  const counts = new Map<number, number>();
  for (const hour of hours) {
    counts.set(hour, (counts.get(hour) ?? 0) + 1);
  }

  return [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0] - right[0])[0]?.[0] ?? 9;
}

function formatPostingWindow(hour: number) {
  const padded = String(hour).padStart(2, '0');
  const next = String((hour + 1) % 24).padStart(2, '0');
  return `${padded}:00-${next}:00`;
}

function platformLabel(platform: string) {
  return platform
    .split('_')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : part))
    .join(' ');
}

function createTopicDraft(rawInput: string, category?: string) {
  const normalized = normalizeWhitespace(rawInput);
  const sourceUrl = extractFirstUrl(normalized);
  const sourceType = inferTopicSourceType(normalized, sourceUrl);
  const targetPlatforms = inferTargetPlatforms(normalized);
  const title = inferTopicTitle(normalized, sourceUrl);
  const angle = inferTopicAngle(normalized, title, sourceType);

  return {
    provider: 'deterministic_topic_draft_extractor',
    model: 'maxsocial-topic-draft-v1',
    title,
    sourceType,
    sourceUrl,
    angle,
    sourceNote: inferSourceNote(normalized, sourceUrl),
    targetPlatforms,
    categorySuggestion: category?.trim() || inferCategorySuggestion(normalized, sourceType),
    confidence: {
      sourceType: sourceUrl ? 'high' : 'medium',
      title: title.length >= 8 ? 'medium' : 'low',
      platforms: targetPlatforms.length > 0 ? 'high' : 'low'
    }
  };
}

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

function extractFirstUrl(value: string) {
  const matched = value.match(/https?:\/\/[^\s，。；;、)）\]}]+/i)?.[0];
  return matched?.replace(/[.,，。；;:：!?！？]+$/u, '') ?? null;
}

function inferTopicSourceType(rawInput: string, sourceUrl: string | null) {
  const lower = rawInput.toLowerCase();

  if (sourceUrl?.includes('github.com')) {
    return 'github';
  }

  if (sourceUrl) {
    return 'website';
  }

  if (lower.includes('codex') || lower.includes('对话') || lower.includes('conversation')) {
    return 'codex_thread';
  }

  if (lower.includes('新闻') || lower.includes('news') || lower.includes('热点')) {
    return 'news';
  }

  if (lower.includes('文档') || lower.includes('document') || lower.includes('pdf')) {
    return 'document';
  }

  return 'manual';
}

function inferTargetPlatforms(rawInput: string) {
  const lower = rawInput.toLowerCase();
  const platforms: string[] = [];
  const platformMatchers: Array<[string, RegExp]> = [
    ['douyin', /抖音|douyin/iu],
    ['bilibili', /b\s*站|bilibili|哔哩哔哩/iu],
    ['wechat_official', /公众号|微信|wechat/iu],
    ['xiaohongshu', /小红书|xiaohongshu|rednote/iu],
    ['telegram', /telegram|tg\b/iu],
    ['x', /\bx\b|twitter|推特/iu],
    ['linkedin', /linkedin|领英/iu]
  ];

  for (const [platform, matcher] of platformMatchers) {
    if (matcher.test(lower)) {
      platforms.push(platform);
    }
  }

  return platforms.length > 0 ? platforms : ['douyin'];
}

function inferTopicTitle(rawInput: string, sourceUrl: string | null) {
  const withoutUrl = sourceUrl ? rawInput.replace(sourceUrl, '') : rawInput;
  const titleSource =
    pickAfterMarker(withoutUrl, ['希望讲清楚', '主题是', '选题是', '标题是', '想做', '讲']) ??
    withoutUrl.split(/[。.!！?？]/u).find((part) => part.trim().length >= 8) ??
    withoutUrl;
  const cleaned = titleSource
    .replace(/^[:：,，\s]+/u, '')
    .replace(/^(如何把|怎么把|关于|一个|一次)/u, '')
    .replace(/(，|,)?\s*(目标平台|来源|链接).*/u, '')
    .trim();

  if (cleaned.length <= 48) {
    return cleaned || '待确认选题';
  }

  return `${cleaned.slice(0, 45)}...`;
}

function inferTopicAngle(rawInput: string, title: string, sourceType: string) {
  const markerAngle = pickAfterMarker(rawInput, ['角度是', '切入角度', '希望讲清楚', '想表达']);
  if (markerAngle) {
    return trimDraftSentence(markerAngle, 220);
  }

  if (sourceType === 'github') {
    return `把 ${title} 拆成一个有来源、有判断、有制作路径的内容项目。`;
  }

  if (sourceType === 'codex_thread') {
    return `把这段对话中已经形成的判断、素材和制作步骤沉淀成可执行的内容项目。`;
  }

  return `围绕 ${title} 提炼一个清晰判断，再决定是否进入内容生产。`;
}

function inferSourceNote(rawInput: string, sourceUrl: string | null) {
  const withoutUrl = sourceUrl ? rawInput.replace(sourceUrl, '') : rawInput;
  return trimDraftSentence(withoutUrl.replace(/^Codex\s*对话[:：]\s*/iu, '').trim(), 360);
}

function inferCategorySuggestion(rawInput: string, sourceType: string) {
  const lower = rawInput.toLowerCase();

  if (lower.includes('发布') || lower.includes('publish') || lower.includes('平台')) {
    return '发布运营';
  }

  if (lower.includes('ai') || lower.includes('agent') || lower.includes('codex') || sourceType === 'github') {
    return 'AI 内容工作流';
  }

  if (lower.includes('产品') || lower.includes('mvp')) {
    return '产品进展';
  }

  return '人工研究';
}

function pickAfterMarker(value: string, markers: string[]) {
  for (const marker of markers) {
    const index = value.indexOf(marker);
    if (index === -1) {
      continue;
    }

    const afterMarker = value.slice(index + marker.length).trim();
    const sentence = afterMarker.split(/[。.!！?？]/u)[0]?.trim();
    if (sentence) {
      return sentence;
    }
  }

  return null;
}

function trimDraftSentence(value: string, maxLength: number) {
  const cleaned = normalizeWhitespace(value).replace(/^[：:,，\s]+/u, '');
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 3)}...` : cleaned;
}

type TopicForEvaluation = {
  angle: string | null;
  category: string | null;
  sourceNote: string | null;
  sourceType: string;
  sourceUrl: string | null;
  targetPlatforms: string[];
  title: string;
};

function createTopicEvaluation(topic: TopicForEvaluation, note?: string) {
  const text = [topic.title, topic.angle, topic.sourceNote, note].filter(Boolean).join(' ');
  const lower = text.toLowerCase();
  const hasSource = Boolean(topic.sourceUrl);
  const isTechTopic =
    lower.includes('github') ||
    lower.includes('agent') ||
    lower.includes('ai') ||
    lower.includes('codex') ||
    lower.includes('openai') ||
    lower.includes('meta');
  const isVideoTopic =
    topic.targetPlatforms.includes('douyin') ||
    topic.targetPlatforms.includes('bilibili') ||
    topic.targetPlatforms.includes('wechat_official');
  const score = Math.min(
    95,
    58 +
      (hasSource ? 10 : 0) +
      (topic.angle ? 10 : 0) +
      (topic.targetPlatforms.length > 0 ? 8 : 0) +
      (isTechTopic ? 7 : 0) +
      (note ? 4 : 0)
  );
  const level = score >= 82 ? 'high' : score >= 68 ? 'medium' : 'low';
  const recommendedPlatforms =
    topic.targetPlatforms.length > 0
      ? topic.targetPlatforms
      : isVideoTopic
        ? ['douyin', 'bilibili', 'wechat_official']
        : ['douyin', 'bilibili', 'x', 'linkedin'];
  const primaryAngle =
    topic.angle?.trim() ||
    (isTechTopic
      ? `${topic.title} 不只是一个工具新闻，更适合切成 AI 创作或工程效率趋势判断。`
      : `${topic.title} 可以先从用户痛点、使用场景和可验证素材切入。`);
  const hook = isTechTopic
    ? `${topic.title} 表面上是一个新项目，但真正值得看的是它背后的 AI 工作流信号。`
    : `${topic.title} 值不值得做，关键不是信息本身，而是它能不能讲出一个清晰判断。`;

  return {
    provider: 'deterministic_topic_evaluator',
    model: 'maxsocial-topic-evaluation-v1',
    value: {
      level,
      score,
      reason:
        level === 'high'
          ? '来源、角度和平台适配都比较明确，可以进入内容项目。'
          : level === 'medium'
            ? '具备可做价值，但建议补足素材或进一步收窄角度。'
            : '当前信息还偏散，建议补充来源、受众和观点后再立项。'
    },
    summary: createTopicSummary(topic),
    whyNow: createTopicWhyNow(topic, isTechTopic),
    audience: isTechTopic ? ['AI 博主受众', '开发者', '产品经理'] : ['内容创作者', '目标平台用户'],
    recommendedPlatforms,
    contentFormat: isVideoTopic ? '横屏/竖屏口播视频 + 发布文案变体' : '短视频观点解读 + 长文观点帖',
    coreAngle: primaryAngle,
    hook,
    materialNeeds: createTopicMaterialNeeds(topic, isTechTopic),
    risks: createTopicRisks(topic, hasSource),
    nextStep: '确认角度和素材后创建内容项目，并把评估结果带入脚本分镜。',
    evaluatedAt: new Date().toISOString()
  };
}

function createTopicSummary(topic: TopicForEvaluation) {
  if (topic.angle) {
    return topic.angle.length > 120 ? `${topic.angle.slice(0, 117)}...` : topic.angle;
  }

  if (topic.sourceNote) {
    return topic.sourceNote.length > 120 ? `${topic.sourceNote.slice(0, 117)}...` : topic.sourceNote;
  }

  return `${topic.title} 是一个待判断的内容想法，需要先明确来源、角度、目标受众和素材证据。`;
}

function createTopicWhyNow(topic: TopicForEvaluation, isTechTopic: boolean) {
  if (topic.sourceType === 'github') {
    return '开源项目和官方文档天然适合做证据型内容，观众也容易通过截图理解判断依据。';
  }

  if (topic.sourceType === 'codex_thread') {
    return 'Codex 对话里已经沉淀了选题、脚本和制作反馈，适合结构化成可复用的内容项目。';
  }

  if (isTechTopic) {
    return 'AI 工具和 Agent 工作流仍在高速变化，适合用短视频讲清楚趋势判断。';
  }

  return '这个想法可以先用轻量评估确认受众、平台和素材，再决定是否投入制作。';
}

function createTopicMaterialNeeds(topic: TopicForEvaluation, isTechTopic: boolean) {
  const needs = ['来源页面截图或链接证据', '一句核心观点', '可做封面的主视觉'];

  if (topic.sourceType === 'github') {
    needs.push('GitHub 仓库首页', 'README/文档关键段落', 'star/fork 或项目状态截图');
  }

  if (isTechTopic) {
    needs.push('官网首页或产品页', '关键功能截图', '事实核验来源');
  }

  if (topic.targetPlatforms.includes('douyin')) {
    needs.push('5-10 秒强钩子口播', '横屏/竖屏安全区预览');
  }

  return [...new Set(needs)].slice(0, 8);
}

function createTopicRisks(topic: TopicForEvaluation, hasSource: boolean) {
  const risks = ['不要把观点判断说成官方结论', '发布前核对项目名称、归属和当前状态'];

  if (!hasSource) {
    risks.push('缺少来源链接，事实可信度和素材证据不足');
  }

  if (!topic.angle) {
    risks.push('角度还不够收敛，容易变成泛泛介绍');
  }

  if (topic.targetPlatforms.length === 0) {
    risks.push('未选择目标平台，后续脚本长度和发布包装难以判断');
  }

  return risks;
}

function getSnapshotPlatforms(snapshot: PublishMetricSnapshotForPerformance) {
  if (snapshot.publishJob.channel?.platform) {
    return [snapshot.publishJob.channel.platform];
  }

  const packageItems = snapshot.publishJob.publishPackage.packageItems;
  if (!Array.isArray(packageItems)) {
    return ['manual_package'];
  }

  const platforms = packageItems.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return [];
    }

    const platform = (item as Record<string, unknown>).platform;
    return typeof platform === 'string' ? [platform] : [];
  });

  const uniquePlatforms = [...new Set(platforms)].slice(0, 6);
  return uniquePlatforms.length > 0 ? uniquePlatforms : ['manual_package'];
}

function toTopicPerformanceSummary(accumulator: TopicPerformanceAccumulator) {
  return {
    topic: accumulator.topic,
    projects: [...accumulator.projects.values()],
    projectCount: accumulator.projectIds.size,
    publishJobCount: accumulator.publishJobCount,
    snapshotCount: accumulator.snapshotCount,
    totals: accumulator.totals,
    engagementRate: calculateRate(accumulator.totals.engagements, accumulator.totals.impressions),
    latestSnapshotAt: accumulator.latestSnapshotAt.toISOString(),
    recommendationSeed: createPerformanceRecommendationSeed(accumulator),
    topPublishJobs: accumulator.topPublishJobs
      .sort((left, right) => right.engagements - left.engagements)
      .slice(0, 3)
  };
}

function createPerformanceRecommendationSeed(accumulator: TopicPerformanceAccumulator) {
  const rate = calculateRate(accumulator.totals.engagements, accumulator.totals.impressions);
  const category = accumulator.topic.category ?? 'Content Strategy';

  if (accumulator.totals.impressions === 0) {
    return `Revisit ${accumulator.topic.title} with a clearer distribution plan before scaling the topic.`;
  }

  if (rate >= 0.08) {
    return `Double down on ${accumulator.topic.title}: adapt the strongest angle into a follow-up topic for ${category}.`;
  }

  if (rate >= 0.03) {
    return `Test a sharper hook for ${accumulator.topic.title} and reuse the same audience problem.`;
  }

  return `Use ${accumulator.topic.title} as a learning signal, but change the angle before creating the next topic.`;
}

function createDistributionRecommendationSeed(label: string, engagementRate: number) {
  if (engagementRate >= 0.08) {
    return `Prioritize ${label} in the next package and adapt the strongest topic angle for this distribution path.`;
  }

  if (engagementRate >= 0.03) {
    return `Keep ${label} in the mix, but test a sharper hook before increasing cadence.`;
  }

  return `Treat ${label} as an attention path: review channel fit, format, and timing before scaling.`;
}

function sumMetricTotals(snapshots: PublishMetricSnapshotForPerformance[]) {
  return snapshots.reduce(
    (accumulator, snapshot) => ({
      impressions: accumulator.impressions + snapshot.impressions,
      engagements: accumulator.engagements + snapshot.engagements,
      clicks: accumulator.clicks + snapshot.clicks,
      shares: accumulator.shares + snapshot.shares,
      comments: accumulator.comments + snapshot.comments,
      saves: accumulator.saves + snapshot.saves
    }),
    { impressions: 0, engagements: 0, clicks: 0, shares: 0, comments: 0, saves: 0 }
  );
}

function createWeeklyReviewSummary(
  topics: ReturnType<typeof toTopicPerformanceSummary>[],
  totals: ReturnType<typeof sumMetricTotals>,
  engagementRate: number
) {
  if (topics.length === 0) {
    return 'No tracked publish metrics were recorded in the last 7 days.';
  }

  const topTopic = topics[0];
  const rate = `${(engagementRate * 100).toFixed(1)}%`;

  return `${topics.length} topic(s) produced ${totals.engagements} engagement(s) from ${totals.impressions} impression(s) this week. ${topTopic.topic.title} is the strongest signal at ${(topTopic.engagementRate * 100).toFixed(1)}%. Workspace engagement rate is ${rate}.`;
}

function createWeeklyReviewActions(
  topics: ReturnType<typeof toTopicPerformanceSummary>[],
  totals: ReturnType<typeof sumMetricTotals>,
  engagementRate: number
) {
  if (topics.length === 0) {
    return [
      'Record release URLs and manual metrics for terminal publish jobs.',
      'Review the next published package once at least one metric snapshot exists.'
    ];
  }

  const actions = [
    topics[0].recommendationSeed,
    engagementRate >= 0.05
      ? 'Turn the winning topic into a follow-up recommendation run.'
      : 'Tighten the hook and channel fit before scaling the next topic.',
    totals.impressions > 0
      ? 'Compare top topic engagement with the weakest topic before planning the next package.'
      : 'Confirm distribution channels because impressions are still missing.'
  ];

  return [...new Set(actions)].slice(0, 4);
}

function createWeeklyOperatingActions(topics: ReturnType<typeof toTopicPerformanceSummary>[]) {
  const amplify = topics
    .filter((topic) => topic.engagementRate >= 0.08)
    .slice(0, 3)
    .map((topic) => ({
      topicId: topic.topic.id,
      projectId: topic.projects[0]?.id ?? null,
      title: topic.topic.title,
      rationale: `互动率 ${(topic.engagementRate * 100).toFixed(1)}%，适合延展为系列或同角度续作。`
    }));
  const stabilize = topics
    .filter((topic) => topic.engagementRate >= 0.03 && topic.engagementRate < 0.08)
    .slice(0, 3)
    .map((topic) => ({
      topicId: topic.topic.id,
      projectId: topic.projects[0]?.id ?? null,
      title: topic.topic.title,
      rationale: `互动率 ${(topic.engagementRate * 100).toFixed(1)}%，保持基本形式并稳定复用。`
    }));
  const test = topics
    .filter((topic) => topic.engagementRate < 0.03 || topic.totals.impressions === 0)
    .slice(0, 3)
    .map((topic) => ({
      topicId: topic.topic.id,
      projectId: topic.projects[0]?.id ?? null,
      title: topic.topic.title,
      rationale: '保留受众问题，下一次测试更明确的钩子、角度或分发渠道。'
    }));

  return { test, amplify, stabilize };
}

function calculateRate(numerator: number, denominator: number) {
  return denominator > 0 ? Number((numerator / denominator).toFixed(4)) : 0;
}

function createMonitorInspirationContent(monitor: {
  kind: string;
  name: string;
  sourceUrl: string | null;
  query: string | null;
}) {
  const source = monitor.sourceUrl ? `Source URL: ${monitor.sourceUrl}.` : null;
  const query = monitor.query ? `Tracking query: ${monitor.query}.` : null;

  return [
    `Controlled source monitor run for ${monitor.name}.`,
    `Monitor kind: ${monitor.kind}.`,
    source,
    query,
    'This is a reviewable input for Trend Radar. It should be inspected before recommendations, projects, or publishing actions.'
  ]
    .filter(Boolean)
    .join(' ');
}

function createMonitorHook(monitor: { sourceUrl: string | null; query: string | null; name: string }) {
  if (monitor.query) {
    return `Watch ${monitor.query} for the next topic batch.`;
  }

  if (monitor.sourceUrl) {
    return `Review this source before turning it into topic candidates.`;
  }

  return `Review ${monitor.name} before using it in recommendations.`;
}
