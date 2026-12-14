import type { PublishJobRecord, PublishMetricSnapshotRecord } from '../../lib/api/client';

/**
 * Observation checkpoints. Metrics are cumulative, so results are only comparable at the same age since publication.
 * A snapshot belongs to a checkpoint when its age (snapshotAt - publishedAt) falls inside that checkpoint's window.
 */
export type CheckpointKey = 'd1' | 'd3' | 'd7';
export type ObservationView = 'latest' | CheckpointKey;
export const checkpoints: ReadonlyArray<{ key: CheckpointKey; days: number; fromHours: number; toHours: number }> = [
  { key: 'd1', days: 1, fromHours: 12, toHours: 48 },
  { key: 'd3', days: 3, fromHours: 48, toHours: 120 },
  { key: 'd7', days: 7, fromHours: 120, toHours: 240 }
];
export const checkpointLabel = (key: ObservationView, zh: boolean) => key === 'latest' ? (zh ? '最新' : 'Latest') : `D+${checkpoints.find((item) => item.key === key)!.days}`;
/** Below this many peer observations a channel baseline is not shown. */
export const minimumBaselineSample = 5;
/** A due checkpoint becomes overdue this long after its due time (the D+1 window is only 24h past due). */
const overdueAfterHours = 12;
const hour = 3600000;

export const platformOf = (job: Pick<PublishJobRecord, 'platform' | 'channel'>) => job.platform || job.channel?.platform || '';
const videoPlatforms = new Set(['douyin', 'tiktok', 'youtube', 'bilibili', 'kuaishou', 'wechat_channels', 'instagram_reels', 'facebook_reels']);
export const isVideoPlatform = (platform: string) => videoPlatforms.has(platform.toLowerCase());

export function ageHours(job: Pick<PublishJobRecord, 'publishedAt'>, at: string | number) {
  const published = Date.parse(job.publishedAt ?? '');
  const time = typeof at === 'number' ? at : Date.parse(at);
  return Number.isFinite(published) && Number.isFinite(time) ? (time - published) / hour : null;
}

export function checkpointOf(job: Pick<PublishJobRecord, 'publishedAt'>, metric: Pick<PublishMetricSnapshotRecord, 'snapshotAt'>): CheckpointKey | null {
  const age = ageHours(job, metric.snapshotAt);
  if (age === null) return null;
  return checkpoints.find((item) => age >= item.fromHours && age < item.toHours)?.key ?? null;
}

const order = (value: PublishMetricSnapshotRecord) => `${value.snapshotAt}|${value.createdAt}|${value.id}`;
const isValid = (metric: PublishMetricSnapshotRecord, now: number) =>
  Number.isFinite(Date.parse(metric.snapshotAt)) && Date.parse(metric.snapshotAt) <= now && Date.parse(metric.createdAt) <= now;

/** Latest valid cumulative observation per job, optionally limited to one checkpoint window. Later corrections at the same time win. */
export function selectObservations(jobs: PublishJobRecord[], metrics: PublishMetricSnapshotRecord[], view: ObservationView, now = Date.now()) {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const selected = new Map<string, PublishMetricSnapshotRecord>();
  for (const metric of metrics) {
    if (!isValid(metric, now)) continue;
    const job = byId.get(metric.publishJobId);
    if (!job) continue;
    if (view !== 'latest' && checkpointOf(job, metric) !== view) continue;
    const previous = selected.get(metric.publishJobId);
    if (!previous || order(metric) > order(previous)) selected.set(metric.publishJobId, metric);
  }
  return selected;
}

export const engagementRate = (metric: Pick<PublishMetricSnapshotRecord, 'impressions' | 'engagements'> | undefined | null) =>
  metric && metric.impressions > 0 ? metric.engagements / metric.impressions : null;

export function median(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Channel baseline: median engagement rate of the most recent peer posts on the same platform at the same checkpoint. */
export function channelBaseline(jobs: PublishJobRecord[], metrics: PublishMetricSnapshotRecord[], platform: string, view: CheckpointKey, excludeJobId?: string, now = Date.now(), limit = 10) {
  const observations = selectObservations(jobs, metrics, view, now);
  const rates = jobs
    .filter((job) => job.status === 'published' && job.id !== excludeJobId && platformOf(job) === platform && observations.has(job.id))
    .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
    .slice(0, limit)
    .map((job) => engagementRate(observations.get(job.id)))
    .filter((rate): rate is number => rate !== null);
  return { rate: median(rates), sample: rates.length };
}

/** Relative performance against the channel baseline (1 = on baseline). Null when the baseline sample is too small. */
export function baselineRatio(jobs: PublishJobRecord[], metrics: PublishMetricSnapshotRecord[], job: PublishJobRecord, view: CheckpointKey, now = Date.now()) {
  const own = engagementRate(selectObservations([job], metrics, view, now).get(job.id));
  const base = channelBaseline(jobs, metrics, platformOf(job), view, job.id, now);
  return { ratio: own !== null && base.rate && base.sample >= minimumBaselineSample ? own / base.rate : null, ...base };
}

export type MetricTask = {
  job: PublishJobRecord; checkpoint: CheckpointKey | null;
  state: 'due' | 'overdue' | 'untracked'; dueAt: number; closesAt: number | null;
};

/**
 * Pending observation work for published jobs:
 * - a checkpoint is due once the post reaches its age and stays open until the window closes;
 * - posts older than the last window with no observation at all are listed as untracked.
 */
export function metricTasks(jobs: PublishJobRecord[], metrics: PublishMetricSnapshotRecord[], now = Date.now()): MetricTask[] {
  const tasks: MetricTask[] = [];
  for (const job of jobs) {
    if (job.status !== 'published') continue;
    const age = ageHours(job, now);
    if (age === null || age < 0) continue;
    const published = Date.parse(job.publishedAt!);
    const own = metrics.filter((metric) => metric.publishJobId === job.id && isValid(metric, now));
    for (const item of checkpoints) {
      const dueAt = published + item.days * 24 * hour;
      const closesAt = published + item.toHours * hour;
      if (now < dueAt || now >= closesAt) continue;
      if (own.some((metric) => checkpointOf(job, metric) === item.key)) continue;
      tasks.push({ job, checkpoint: item.key, state: now - dueAt > overdueAfterHours * hour ? 'overdue' : 'due', dueAt, closesAt });
    }
    if (!own.length && age >= checkpoints[checkpoints.length - 1].toHours) tasks.push({ job, checkpoint: null, state: 'untracked', dueAt: published, closesAt: null });
  }
  const rank = { overdue: 0, due: 1, untracked: 2 };
  return tasks.sort((a, b) => rank[a.state] - rank[b.state] || a.dueAt - b.dueAt);
}

/** Suggested observation time for a checkpoint: the checkpoint age, never in the future. */
export function suggestedObservationTime(job: Pick<PublishJobRecord, 'publishedAt'>, checkpoint: CheckpointKey | null, now = Date.now()) {
  const published = Date.parse(job.publishedAt ?? '');
  if (!checkpoint || !Number.isFinite(published)) return now;
  return Math.min(now, published + checkpoints.find((item) => item.key === checkpoint)!.days * 24 * hour);
}
