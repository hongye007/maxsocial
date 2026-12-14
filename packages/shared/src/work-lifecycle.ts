/**
 * Work release summary across ALL publish packages of a work (see docs/02-domain/work-release-handoff.md).
 *
 * A release target is a platform that has been put into a (non-archived) publish package.
 * Each target follows its latest real job; held reservation jobs never count as delivery.
 * "Published" is derived, never stored: adding a new target moves a complete work back to partial.
 */

export const RELEASE_HOLD_JOB_PROVIDER = 'project_release_hold';

export type WorkReleaseTargetState = 'pending' | 'in_progress' | 'published' | 'failed' | 'cancelled';
export type WorkReleasePhase = 'none' | 'pending' | 'partial' | 'complete';

export type WorkReleaseJobInput = {
  platform: string | null;
  status: string;
  provider: string;
  releaseUrl?: string | null;
  createdAt: string | Date;
};

export type WorkReleaseSummary = {
  phase: WorkReleasePhase;
  required: number;
  published: number;
  inProgress: number;
  failed: number;
  pending: number;
  targets: Array<{ platform: string; state: WorkReleaseTargetState }>;
};

function jobState(job: WorkReleaseJobInput): WorkReleaseTargetState {
  if (job.status === 'published') return job.provider === 'manual_handoff' && !job.releaseUrl ? 'in_progress' : 'published';
  if (job.status === 'failed') return 'failed';
  if (job.status === 'cancelled') return 'cancelled';
  return 'in_progress';
}

export function summarizeWorkRelease(input: { packagedPlatforms: readonly string[]; jobs: readonly WorkReleaseJobInput[] }): WorkReleaseSummary {
  const latestByPlatform = new Map<string, WorkReleaseJobInput>();
  for (const job of input.jobs) {
    if (!job.platform || job.provider === RELEASE_HOLD_JOB_PROVIDER) continue;
    const previous = latestByPlatform.get(job.platform);
    if (!previous || new Date(job.createdAt).getTime() >= new Date(previous.createdAt).getTime()) latestByPlatform.set(job.platform, job);
  }
  const platforms = [...new Set([...input.packagedPlatforms, ...latestByPlatform.keys()])].filter(Boolean);
  const targets = platforms.map((platform) => {
    const job = latestByPlatform.get(platform);
    return { platform, state: job ? jobState(job) : ('pending' as const) };
  });
  const active = targets.filter((target) => target.state !== 'cancelled');
  const count = (state: WorkReleaseTargetState) => active.filter((target) => target.state === state).length;
  const published = count('published');
  const required = active.length;
  const phase: WorkReleasePhase = required === 0
    ? 'none'
    : published === required ? 'complete' : published > 0 ? 'partial' : 'pending';
  return { phase, required, published, inProgress: count('in_progress'), failed: count('failed'), pending: count('pending'), targets };
}

export function packagedPlatformsFromItems(packageItems: unknown): string[] {
  if (!Array.isArray(packageItems)) return [];
  return packageItems.flatMap((item: unknown) =>
    item && typeof item === 'object' && 'platform' in item && typeof (item as { platform: unknown }).platform === 'string'
      ? [(item as { platform: string }).platform]
      : []);
}

export type WorkCreationState = 'drafting' | 'finalized' | 'revising' | 'archived';
export type WorkListGroup = 'creating' | 'ready' | 'publishing' | 'published' | 'archived';

export type WorkLifecycle = {
  creation: WorkCreationState;
  group: WorkListGroup;
  finalizedVersion: number;
  release: WorkReleaseSummary;
};

/**
 * Single list/overview derivation (design §3.3):
 * 创作中 (no master or an open revision) · 待发布 (finalized, nothing published) · 发布中 (some published / in flight)
 * · 已发布 (every active target published) · 已归档.
 */
export function deriveWorkLifecycle(work: {
  status: string;
  finalizedAt?: string | Date | null;
  finalizedVersion?: number | null;
  revisionRequestedAt?: string | Date | null;
}, release: WorkReleaseSummary): WorkLifecycle {
  const finalizedVersion = work.finalizedVersion ?? 0;
  if (work.status === 'archived') return { creation: 'archived', group: 'archived', finalizedVersion, release };
  const creation: WorkCreationState = work.revisionRequestedAt ? 'revising' : work.finalizedAt ? 'finalized' : 'drafting';
  let group: WorkListGroup;
  if (creation === 'revising') group = release.published > 0 ? 'publishing' : 'creating';
  else if (release.phase === 'complete') group = 'published';
  else if (release.phase === 'partial' || release.inProgress > 0 || release.failed > 0) group = 'publishing';
  else if (creation === 'finalized' || release.phase === 'pending') group = 'ready';
  else group = 'creating';
  return { creation, group, finalizedVersion, release };
}
