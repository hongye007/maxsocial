import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import { channelPlatformSchema, type SaveFeedbackReviewInput, type CreateFeedbackProposalInput } from '@maxsocial/shared';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { stableRequestDigest } from '../local-runtime/task-leases.js';
import { readFeedbackEvidence } from './feedback-evidence.js';
import { feedbackPolicyVersion } from './feedback-policy.js';
const roles = ['owner', 'admin', 'editor', 'operator'] as const;
const planInclude = { strategy: { include: { channel: true } }, items: { include: { series: true, project: true }, orderBy: { plannedFor: 'asc' as const } } };

@Injectable()
export class FeedbackService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService, @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService) {}
  async candidates(userId: string, workspaceId: string, window?: { windowStart: string; windowEnd: string }) {
    const member = await this.access.requireMembership(userId, workspaceId);
    const end = window ? new Date(window.windowEnd) : new Date();
    const start = window ? new Date(window.windowStart) : new Date(end.getTime() - 7 * 86400000);
    const result = await readFeedbackEvidence(this.db, workspaceId, start, end);
    const metricJobs = await this.db.publishJob.findMany({ where: { workspaceId, status: 'published' }, include: { publishPackage: { select: { projectId: true, title: true } }, channel: { select: { platform: true } } }, orderBy: { publishedAt: 'desc' }, take: 100 });
    return { ...result, canManage: roles.includes(member.role as typeof roles[number]), canRecordMetrics: ['owner', 'admin', 'operator'].includes(member.role), metricJobs: metricJobs.map((job) => ({ id: job.id, projectId: job.publishPackage.projectId, title: job.publishPackage.title, platform: job.platform ?? job.channel?.platform ?? null })) };
  }
  async list(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    return this.db.feedbackReview.findMany({ where: { workspaceId }, include: { decisions: true, plans: { include: planInclude } }, orderBy: { createdAt: 'desc' }, take: 30 });
  }
  async save(userId: string, workspaceId: string, input: SaveFeedbackReviewInput) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    const digest = stableRequestDigest(input);
    return this.db.$transaction(async (tx) => {
      await tx.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
      const previous = await tx.feedbackReview.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey: input.requestKey } }, include: { decisions: true, plans: { include: planInclude } } });
      if (previous) { if (previous.requestDigest !== digest) throw new ConflictException('Review request key reused with changed decisions.'); return previous; }
      if (input.parentReviewId && !await tx.feedbackReview.findFirst({ where: { id: input.parentReviewId, workspaceId } })) throw new NotFoundException('Parent review not found.');
      const evidence = await readFeedbackEvidence(tx, workspaceId, new Date(input.windowStart), new Date(input.windowEnd));
      const selected = input.decisions.map((decision) => {
        const source = evidence.candidates.find((entry) => entry.projectId === decision.projectId);
        if (!source) throw new BadRequestException('Every source work must have complete release evidence in this workspace.');
        if (source.evidenceDigest !== decision.evidenceDigest) throw new ConflictException('Metric evidence changed. Refresh and review the new values before saving.');
        return { ...decision, source };
      });
      const review = await tx.feedbackReview.create({ data: { workspaceId, requestKey: input.requestKey, requestDigest: digest, parentReviewId: input.parentReviewId,
        windowStart: new Date(input.windowStart), windowEnd: new Date(input.windowEnd), capturedAt: new Date(evidence.capturedAt), policyVersion: feedbackPolicyVersion, note: input.note, createdById: userId,
        decisions: { create: selected.map((entry) => ({ projectId: entry.projectId, action: entry.action, rationale: entry.rationale, recommendedAction: entry.source.evidence.action, evidenceDigest: entry.source.evidenceDigest, evidence: entry.source.evidence as Prisma.InputJsonObject })) }
      }, include: { decisions: true, plans: { include: planInclude } } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'feedback_review.saved', entityType: 'FeedbackReview', entityId: review.id, metadata: { policyVersion: feedbackPolicyVersion, parentReviewId: input.parentReviewId ?? null, decisionCount: selected.length, immutable: true } } });
      await tx.notification.create({ data: { workspaceId, userId, type: 'feedback_review.saved', title: 'Feedback review saved', body: 'Metric evidence and human decisions were preserved; follow-ups require confirmation.', entityType: 'FeedbackReview', entityId: review.id } });
      return review;
    }, { timeout: 20000 });
  }
  async propose(userId: string, workspaceId: string, reviewId: string, input: CreateFeedbackProposalInput) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    const digest = stableRequestDigest({ reviewId, ...input });
    return this.db.$transaction(async (tx) => {
      await tx.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
      const previous = await tx.contentPlan.findUnique({ where: { workspaceId_feedbackRequestKey: { workspaceId, feedbackRequestKey: input.requestKey } }, include: planInclude });
      if (previous) { if (previous.feedbackRequestDigest !== digest) throw new ConflictException('Proposal request key reused with changed input.'); return previous; }
      const review = await tx.feedbackReview.findFirst({ where: { id: reviewId, workspaceId }, include: { decisions: true } });
      if (!review) throw new NotFoundException('Review not found.');
      const strategy = await resolveProposalStrategy(tx, workspaceId, userId, input.strategyId);
      const start = new Date(); const end = new Date(start.getTime() + 13 * 86400000);
      const items = [];
      for (const [position, item] of input.items.entries()) {
        const decision = review.decisions.find((entry) => entry.id === item.decisionId);
        if (!decision || decision.action === 'hold') throw new BadRequestException('Select non-held decisions from this review.');
        const source = decision.evidence as unknown as Awaited<ReturnType<typeof readFeedbackEvidence>>['candidates'][number]['evidence'];
        const sourceProject = await tx.contentProject.findFirst({ where: { id: decision.projectId, workspaceId, status: { not: 'archived' } } });
        if (!sourceProject) throw new BadRequestException('Restore the source work before proposing a follow-up.');
        const existingSeries = item.kind === 'topic' && source.sourceSeriesId ? await tx.contentSeries.findFirst({ where: { id: source.sourceSeriesId, workspaceId, status: 'active' } }) : null;
        const angle = decision.action === 'test' ? '改变一个钩子或角度进行对照' : decision.action === 'amplify' ? '延展高信号主题并验证可重复性' : '保留结构并复用到相邻案例';
        const title = item.title ?? `${source.title.slice(0, 130)} · ${angle}`;
        const brief = item.brief ?? `来源作品：${source.title}。复盘决策：${decision.action}；${decision.rationale}。下一轮：${angle}。保留来源边界，重新核实事实、素材与目标平台；指标为已记录来源的观察信号，不代表因果结论。`;
        const feedback = { reviewId: review.id, decisionId: decision.id, sourceProjectId: decision.projectId, sourceTopicId: source.sourceTopicId, sourceSeriesId: source.sourceSeriesId, metricSnapshotIds: source.metricSnapshotIds, action: decision.action, recommendedAction: decision.recommendedAction, rationale: decision.rationale, evidenceDigest: decision.evidenceDigest, policyVersion: review.policyVersion, sourceUrl: source.sourceUrl,
          ...(item.kind === 'series' ? { proposedSeries: { name: item.seriesName ?? `${source.title.slice(0, 130)} · 延展系列`, description: brief, defaultGoal: source.sourceGoal } } : {}) };
        const platforms = channelPlatformSchema.array().safeParse(source.targetPlatforms);
        if (!platforms.success) throw new BadRequestException('Adapt unsupported source platforms before proposing follow-ups.');
        items.push({ workspaceId, seriesId: existingSeries?.id, feedbackDecisionId: decision.id, goal: source.sourceGoal, title, brief, rationale: decision.rationale, targetPlatforms: platforms.data,
          plannedFor: new Date(start.getTime() + Math.floor(position * 13 / Math.max(input.items.length - 1, 1)) * 86400000), metadata: { source: 'feedback', proposalKind: item.kind, feedback } as Prisma.InputJsonObject });
      }
      const plan = await tx.contentPlan.create({ data: { workspaceId, strategyId: strategy.id, feedbackReviewId: review.id, feedbackRequestKey: input.requestKey, feedbackRequestDigest: digest,
        title: `复盘回流 · ${review.createdAt.toISOString().slice(0, 10)}`, periodStart: start, periodEnd: end, summary: review.note, mixSnapshot: strategy.contentMix as Prisma.InputJsonValue,
        source: { provider: 'feedback_review', reviewId: review.id, decisionIds: input.items.map((item) => item.decisionId), policyVersion: review.policyVersion }, items: { create: items }
      }, include: planInclude });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'feedback_proposal.created', entityType: 'ContentPlan', entityId: plan.id, metadata: { reviewId, itemCount: items.length, createsWorkBeforeConfirmation: false } } });
      return plan;
    }, { timeout: 20000 });
  }
}

/** Explicit strategy wins; otherwise the workspace strategy, then any strategy. A missing strategy gets an audited, editable default so feedback proposals are not blocked by setup. */
async function resolveProposalStrategy(tx: Prisma.TransactionClient, workspaceId: string, userId: string, strategyId?: string) {
  if (strategyId) {
    const explicit = await tx.contentStrategy.findFirst({ where: { id: strategyId, workspaceId } });
    if (!explicit) throw new NotFoundException('Strategy not found.');
    return explicit;
  }
  const existing = await tx.contentStrategy.findFirst({ where: { workspaceId, scopeKey: 'workspace' } })
    ?? await tx.contentStrategy.findFirst({ where: { workspaceId }, orderBy: { updatedAt: 'desc' } });
  if (existing) return existing;
  const created = await tx.contentStrategy.create({ data: {
    workspaceId, scopeKey: 'workspace', name: '默认内容策略', positioning: '由复盘回流自动创建，可在内容策略中修改。',
    audience: '待补充', audiencePromise: '待补充', contentPillars: ['复盘回流'], corePoints: [], voice: '待补充',
    contentMix: { reach: 40, trust: 30, identity: 30 }
  } });
  await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'content_strategy.default_created', entityType: 'ContentStrategy', entityId: created.id, metadata: { reason: 'feedback_proposal_without_strategy' } } });
  return created;
}
