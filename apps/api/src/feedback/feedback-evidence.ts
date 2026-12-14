import { isWorkReleaseComplete, requiredPublishPlatforms } from '@maxsocial/shared';
import type { Prisma } from '@maxsocial/db';
import { stableRequestDigest } from '../local-runtime/task-leases.js';
import { feedbackPolicyVersion, recommendFeedback } from './feedback-policy.js';

export async function readFeedbackEvidence(db: Prisma.TransactionClient, workspaceId: string, windowStart: Date, windowEnd: Date, capturedAt = new Date()) {
  const through = new Date(Math.min(windowEnd.getTime(), capturedAt.getTime()));
  const defaults = await db.productionDefault.findMany({ where: { workspaceId } });
  const projects = await db.contentProject.findMany({ where: { workspaceId, status: { not: 'archived' } },
    include: { topic: true, series: true, publishPackages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: {
      jobs: { orderBy: { id: 'asc' }, include: { channel: { select: { id: true, platform: true, accountName: true } }, metricSnapshots: {
        where: { snapshotAt: { gte: windowStart, lte: through }, createdAt: { lte: capturedAt } },
        orderBy: [{ snapshotAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 1
      } } }
    } } }, orderBy: { updatedAt: 'desc' }, take: 200 });
  const candidates = [];
  for (const project of projects) {
    const packet = project.publishPackages.find((entry) => entry.status !== 'archived');
    if (!packet || !isWorkReleaseComplete(packet.jobs, requiredPublishPlatforms(packet.packageItems, project.topic.targetPlatforms))) continue;
    const jobs = packet.jobs.filter((job) => job.status === 'published' && !packet.jobs.some((next) => next.retryOfJobId === job.id && next.publishPackageId === job.publishPackageId && (next.platform ?? next.channel?.platform) === (job.platform ?? job.channel?.platform)));
    const measured = jobs.flatMap((job) => job.metricSnapshots);
    const totals = measured.reduce((sum, metric) => ({ impressions: sum.impressions + metric.impressions, engagements: sum.engagements + metric.engagements, clicks: sum.clicks + metric.clicks, shares: sum.shares + metric.shares, comments: sum.comments + metric.comments, saves: sum.saves + metric.saves }), { impressions: 0, engagements: 0, clicks: 0, shares: 0, comments: 0, saves: 0 });
    const recommendation = recommendFeedback({ ...totals, measuredJobs: measured.length, requiredJobs: jobs.length });
    const inherited = defaults.find((entry) => entry.seriesId === project.seriesId && entry.seriesId !== null) ?? defaults.find((entry) => entry.scopeKey === 'workspace');
    const evidence = {
      policyVersion: feedbackPolicyVersion, windowStart: windowStart.toISOString(), windowEnd: windowEnd.toISOString(),
      sourceProjectId: project.id, sourceTopicId: project.topicId, title: project.title, brief: project.brief,
      sourceSeriesId: project.seriesId, sourceSeriesName: project.series?.name ?? null, sourceSeriesStatus: project.series?.status ?? null, sourceGoal: project.contentGoal,
      productionDefaults: inherited ? { sourceDefaultId: inherited.id, sourceDefaultRevision: inherited.revision, recipeId: inherited.recipeId, recipeVersion: inherited.recipeVersion, targetPlatforms: inherited.targetPlatforms } : null,
      sourceUrl: project.topic.sourceUrl, sourceNote: project.topic.sourceNote, sourceFeedbackDecisionId: project.feedbackDecisionId,
      publishPackageId: packet.id, targetPlatforms: requiredPublishPlatforms(packet.packageItems, project.topic.targetPlatforms),
      jobs: jobs.map((job) => ({ id: job.id, platform: job.platform ?? job.channel?.platform ?? null, channelId: job.channelId, accountName: job.targetAccount ?? job.channel?.accountName ?? null, status: job.status, releaseUrl: job.releaseUrl, externalId: job.externalId, evidenceSource: job.provider === 'manual_handoff' ? 'operator_reported' : 'stored_job_record',
        metric: job.metricSnapshots[0] ? { id: job.metricSnapshots[0].id, snapshotAt: job.metricSnapshots[0].snapshotAt.toISOString(), recordedAt: job.metricSnapshots[0].createdAt.toISOString(), source: job.metricSnapshots[0].source, note: job.metricSnapshots[0].note,
          impressions: job.metricSnapshots[0].impressions, engagements: job.metricSnapshots[0].engagements, clicks: job.metricSnapshots[0].clicks, shares: job.metricSnapshots[0].shares, comments: job.metricSnapshots[0].comments, saves: job.metricSnapshots[0].saves } : null })),
      metricSnapshotIds: measured.map((metric) => metric.id).sort(), totals, measuredJobs: measured.length, requiredJobs: jobs.length, ...recommendation
    };
    candidates.push({ projectId: project.id, evidenceDigest: stableRequestDigest(evidence), evidence });
  }
  return { policyVersion: feedbackPolicyVersion, windowStart: windowStart.toISOString(), windowEnd: windowEnd.toISOString(), capturedAt: capturedAt.toISOString(), candidates, excludedWorkCount: projects.length - candidates.length, limit: 200 };
}
