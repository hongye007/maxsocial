import type { AgentTaskRecord, ContentProjectRecord } from '../../lib/api/client';

export const RECENT_FAILURE_WINDOW_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type ProjectStage = NonNullable<ContentProjectRecord['currentStage']>;

export const homeStageOrder: readonly ProjectStage[] = [
  'brief',
  'script',
  'assets',
  'preview',
  'final',
  'package',
  'release'
];

export const homeStageLabels: Record<ProjectStage, readonly [string, string]> = {
  brief: ['简报', 'Brief'],
  script: ['口播', 'Script'],
  assets: ['素材', 'Assets'],
  preview: ['预览', 'Preview'],
  final: ['成稿', 'Final'],
  package: ['打包', 'Package'],
  release: ['发布', 'Release']
};

export const homeStageNextAction: Record<ProjectStage, readonly [string, string]> = {
  brief: ['确认简报', 'Confirm brief'],
  script: ['确认口播', 'Confirm script'],
  assets: ['补充素材', 'Add assets'],
  preview: ['审阅样片', 'Review preview'],
  final: ['确认成片', 'Approve final'],
  package: ['准备发布包', 'Prepare package'],
  release: ['回填发布回执', 'Record receipt']
};

export function resolveProjectStage(stage: ContentProjectRecord['currentStage']): ProjectStage {
  return stage && stage in homeStageLabels ? stage : 'brief';
}

export function nextActionForStage(stage: ContentProjectRecord['currentStage'], zh: boolean): string {
  const pair = homeStageNextAction[resolveProjectStage(stage)];
  return zh ? pair[0] : pair[1];
}

export type AttentionKind = 'fix' | 'review' | 'publish';
export type AttentionFilter = 'all' | AttentionKind;

export interface AttentionItem {
  id: string;
  kind: AttentionKind;
  projectId: string | null;
  title: string;
  updatedAt: string;
  stage?: ProjectStage;
  task?: AgentTaskRecord;
  failureCount?: number;
}

export interface HomeAttentionSummary {
  items: AttentionItem[];
  counts: Record<AttentionFilter, number>;
  olderFailureGroups: number;
  olderFailureTasks: number;
  attentionProjectIds: Set<string>;
}

const kindPriority: Record<AttentionKind, number> = {
  fix: 0,
  review: 1,
  publish: 2
};

function toMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Merges unresolved recent task failures, in-review projects, and approved-but-unreleased projects
 * into one prioritized "Needs you" queue:
 * - Failures whose project has a newer completed task are treated as resolved and excluded.
 * - Unresolved failure groups older than RECENT_FAILURE_WINDOW_DAYS (14d) collapse into olderFailure*.
 * - Priority: fix > review > publish, then updatedAt descending.
 */
export function buildHomeAttention(
  projects: readonly ContentProjectRecord[],
  tasks: readonly AgentTaskRecord[],
  nowMs: number = Date.now(),
  windowDays: number = RECENT_FAILURE_WINDOW_DAYS
): HomeAttentionSummary {
  const activeProjects = projects.filter(p => p.status !== 'archived');
  const projectById = new Map(activeProjects.map(p => [p.id, p]));
  const archivedIds = new Set(projects.filter(p => p.status === 'archived').map(p => p.id));

  // Track latest completed task timestamp per project to ignore failures that were later resolved
  const latestCompletedByProject = new Map<string, number>();
  for (const task of tasks) {
    if (task.status !== 'completed' || !task.projectId) continue;
    const ts = toMs(task.completedAt ?? task.updatedAt);
    const prev = latestCompletedByProject.get(task.projectId) ?? 0;
    if (ts > prev) latestCompletedByProject.set(task.projectId, ts);
  }

  // Group unresolved failed/interrupted tasks by project (or task id if unlinked)
  const failureGroups = new Map<string, { latest: AgentTaskRecord; count: number; project: ContentProjectRecord | null }>();
  for (const task of tasks) {
    if (task.status !== 'failed' && task.status !== 'interrupted') continue;
    if (task.projectId && archivedIds.has(task.projectId)) continue;
    if (task.projectId) {
      const resolvedAt = latestCompletedByProject.get(task.projectId);
      if (resolvedAt && toMs(task.updatedAt) <= resolvedAt) continue;
    }
    const key = task.projectId ?? task.id;
    const project = task.projectId ? projectById.get(task.projectId) ?? null : null;
    const existing = failureGroups.get(key);
    if (!existing) {
      failureGroups.set(key, { latest: task, count: 1, project });
    } else {
      existing.count += 1;
      if (toMs(task.updatedAt) > toMs(existing.latest.updatedAt)) {
        existing.latest = task;
      }
    }
  }

  const cutoffMs = nowMs - windowDays * MS_PER_DAY;
  const items: AttentionItem[] = [];
  let olderFailureGroups = 0;
  let olderFailureTasks = 0;

  for (const group of failureGroups.values()) {
    const latestMs = toMs(group.latest.updatedAt);
    if (latestMs < cutoffMs) {
      olderFailureGroups += 1;
      olderFailureTasks += group.count;
      continue;
    }
    items.push({
      id: `fix:${group.latest.id}`,
      kind: 'fix',
      projectId: group.latest.projectId,
      title: group.project?.title ?? '',
      updatedAt: group.latest.updatedAt,
      task: group.latest,
      failureCount: group.count
    });
  }

  for (const project of activeProjects) {
    if (project.status === 'reviewing') {
      items.push({
        id: `review:${project.id}`,
        kind: 'review',
        projectId: project.id,
        title: project.title,
        updatedAt: project.updatedAt,
        stage: resolveProjectStage(project.currentStage)
      });
    } else if (project.status === 'approved' && project.currentStage !== 'release') {
      items.push({
        id: `publish:${project.id}`,
        kind: 'publish',
        projectId: project.id,
        title: project.title,
        updatedAt: project.updatedAt,
        stage: resolveProjectStage(project.currentStage)
      });
    }
  }

  items.sort((a, b) => {
    const pDiff = kindPriority[a.kind] - kindPriority[b.kind];
    if (pDiff !== 0) return pDiff;
    return toMs(b.updatedAt) - toMs(a.updatedAt);
  });

  const counts: Record<AttentionFilter, number> = {
    all: items.length,
    fix: items.filter(i => i.kind === 'fix').length,
    review: items.filter(i => i.kind === 'review').length,
    publish: items.filter(i => i.kind === 'publish').length
  };

  const attentionProjectIds = new Set<string>();
  for (const item of items) {
    if (item.projectId) attentionProjectIds.add(item.projectId);
  }

  return {
    items,
    counts,
    olderFailureGroups,
    olderFailureTasks,
    attentionProjectIds
  };
}

/**
 * Returns active in-progress projects that are NOT already surfaced in the AttentionQueue,
 * sorted by updatedAt descending.
 */
export function selectContinueProjects(
  projects: readonly ContentProjectRecord[],
  attentionProjectIds: ReadonlySet<string>,
  limit = 6
): ContentProjectRecord[] {
  return projects
    .filter(p => p.status !== 'archived' && !attentionProjectIds.has(p.id))
    .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt))
    .slice(0, limit);
}
