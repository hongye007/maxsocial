import type { PublishJobRecord, PublishMetricSnapshotRecord, PublishPackageRecord } from '../../lib/api/client';
import { baselineRatio, median, selectObservations, type ObservationView } from './review-checkpoints';

export type ReviewPeriod = 'all' | '7' | '30' | '90';
export type AnalyticsRow = {
  id: string; title: string; projectId: string; projectTitle: string;
  jobs: PublishJobRecord[]; metrics: PublishMetricSnapshotRecord[];
  impressions: number; engagements: number; rate: number | null; latestAt: string;
  /** Median of per-post engagement rate / channel baseline at the same checkpoint; null for "latest" or thin baselines. */
  baseline: number | null;
};

/** Each observation is cumulative. Count only the latest non-future snapshot per successful job. */
export function latestReviewMetrics(metrics: PublishMetricSnapshotRecord[], now = Date.now()) {
  const latest = new Map<string, PublishMetricSnapshotRecord>();
  for (const metric of metrics) {
    if (!Number.isFinite(Date.parse(metric.snapshotAt)) || Date.parse(metric.snapshotAt) > now || Date.parse(metric.createdAt) > now) continue;
    const previous = latest.get(metric.publishJobId);
    const order = (value: PublishMetricSnapshotRecord) => `${value.snapshotAt}|${value.createdAt}|${value.id}`;
    if (!previous || order(metric) > order(previous)) latest.set(metric.publishJobId, metric);
  }
  return [...latest.values()];
}

export function buildAnalyticsRows({ packages, jobs, metrics, scope, platform, period, query, view = 'latest', now = Date.now() }: {
  packages: PublishPackageRecord[]; jobs: PublishJobRecord[]; metrics: PublishMetricSnapshotRecord[];
  scope: 'work' | 'project'; platform: string; period: ReviewPeriod; query: string; view?: ObservationView; now?: number;
}): AnalyticsRow[] {
  const tracked = view === 'latest'
    ? new Map(latestReviewMetrics(metrics, now).map(metric => [metric.publishJobId, metric]))
    : selectObservations(jobs, metrics, view, now);
  // Period is a publication cohort, not a sum of cumulative snapshots within that period.
  const since = period === 'all' ? -Infinity : now - Number(period) * 86400000;
  const rows = new Map<string, AnalyticsRow & { ratios: number[] }>();
  for (const job of jobs) {
    const publishedAt = Date.parse(job.publishedAt ?? '');
    if (job.status !== 'published' || !Number.isFinite(publishedAt) || publishedAt < since || publishedAt > now) continue;
    if (platform !== 'all' && platform !== (job.platform || job.channel?.platform)) continue;
    const pkg = packages.find(item => item.id === job.publishPackageId);
    if (!pkg) continue;
    if (![pkg.title,pkg.project.title,job.channel?.accountName].filter(Boolean).join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) continue;
    const id = scope === 'work' ? pkg.id : pkg.projectId;
    const row = rows.get(id) ?? {id,title:scope === 'work' ? pkg.title : pkg.project.title,projectId:pkg.projectId,projectTitle:pkg.project.title,
      jobs:[],metrics:[],impressions:0,engagements:0,rate:null,latestAt:job.publishedAt!,baseline:null,ratios:[]};
    row.jobs.push(job);
    const metric = tracked.get(job.id);
    if (metric) {
      row.metrics.push(metric);row.impressions += metric.impressions;row.engagements += metric.engagements;
      if (view !== 'latest') { const { ratio } = baselineRatio(jobs, metrics, job, view, now); if (ratio !== null) row.ratios.push(ratio); }
    }
    row.rate = row.impressions > 0 ? row.engagements / row.impressions : null;
    row.baseline = median(row.ratios);
    if (job.publishedAt! > row.latestAt) row.latestAt = job.publishedAt!;
    rows.set(id,row);
  }
  return [...rows.values()].map(({ ratios: _ratios, ...row }) => row);
}
