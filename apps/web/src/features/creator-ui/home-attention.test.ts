import assert from 'node:assert/strict';
import type { AgentTaskRecord, ContentProjectRecord } from '../../lib/api/client';
import {
  buildHomeAttention,
  nextActionForStage,
  selectContinueProjects
} from './home-attention';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();

function makeProject(overrides: Partial<ContentProjectRecord> & { id: string; title: string }): ContentProjectRecord {
  return {
    workspaceId: 'ws-1',
    topicId: 'topic-1',
    brief: null,
    status: 'planning',
    agentProfileId: null,
    agentMode: null,
    currentStage: 'brief',
    stageMetadata: null,
    contentGoal: 'reach',
    seriesId: null,
    series: null,
    plannedFor: null,
    contentHypothesis: null,
    archivedAt: null,
    archiveReason: null,
    archivePreviousStatus: null,
    planItem: null,
    createdAt: daysAgo(10),
    updatedAt: daysAgo(1),
    topic: { id: 'topic-1', title: overrides.title } as ContentProjectRecord['topic'],
    variants: [],
    aiTaskRuns: [],
    assets: [],
    ...overrides
  };
}

function makeTask(overrides: Partial<AgentTaskRecord> & { id: string }): AgentTaskRecord {
  return {
    workspaceId: 'ws-1',
    projectId: null,
    conversationId: null,
    runtimeId: null,
    kind: 'render',
    status: 'failed',
    input: {},
    result: null,
    failureReason: 'Render failed',
    claimedAt: null,
    startedAt: null,
    completedAt: null,
    createdAt: daysAgo(2),
    updatedAt: daysAgo(2),
    ...overrides
  };
}

// 1. Excludes failures that were later resolved by a completed task on the same project
{
  const p1 = makeProject({ id: 'p-resolved', title: '已重试成功作品', status: 'editing', currentStage: 'preview' });
  const tasks: AgentTaskRecord[] = [
    makeTask({ id: 't-old-fail', projectId: 'p-resolved', status: 'failed', updatedAt: daysAgo(3) }),
    makeTask({ id: 't-new-ok', projectId: 'p-resolved', status: 'completed', updatedAt: daysAgo(1), completedAt: daysAgo(1) })
  ];
  const res = buildHomeAttention([p1], tasks, NOW);
  assert.equal(res.counts.fix, 0);
  assert.equal(res.counts.all, 0);
}

// 2. Separates failures older than 14 days into olderFailureGroups / olderFailureTasks
{
  const pRecent = makeProject({ id: 'p-recent', title: '近期失败作品' });
  const pOld = makeProject({ id: 'p-old', title: '历史失败作品' });
  const tasks: AgentTaskRecord[] = [
    makeTask({ id: 't-r1', projectId: 'p-recent', status: 'failed', updatedAt: daysAgo(2) }),
    makeTask({ id: 't-r2', projectId: 'p-recent', status: 'interrupted', updatedAt: daysAgo(1) }),
    makeTask({ id: 't-o1', projectId: 'p-old', status: 'failed', updatedAt: daysAgo(20) }),
    makeTask({ id: 't-o2', projectId: 'p-old', status: 'failed', updatedAt: daysAgo(18) })
  ];
  const res = buildHomeAttention([pRecent, pOld], tasks, NOW);
  assert.equal(res.counts.fix, 1);
  assert.equal(res.items[0]?.failureCount, 2);
  assert.equal(res.olderFailureGroups, 1);
  assert.equal(res.olderFailureTasks, 2);
}

// 3. Orders attention items by priority: fix > review > publish, and deduplicates continue list
{
  const pFix = makeProject({ id: 'p-fix', title: '修复项', status: 'editing', updatedAt: daysAgo(4) });
  const pReview = makeProject({ id: 'p-rev', title: '审阅项', status: 'reviewing', currentStage: 'preview', updatedAt: daysAgo(1) });
  const pPub = makeProject({ id: 'p-pub', title: '发布项', status: 'approved', currentStage: 'package', updatedAt: daysAgo(0.5) });
  const pDone = makeProject({ id: 'p-rel', title: '已发布', status: 'approved', currentStage: 'release', updatedAt: daysAgo(0.2) });
  const pCont = makeProject({ id: 'p-cont', title: '继续创作项', status: 'planning', currentStage: 'script', updatedAt: daysAgo(2) });
  const tasks: AgentTaskRecord[] = [
    makeTask({ id: 't-fix', projectId: 'p-fix', status: 'failed', updatedAt: daysAgo(3) })
  ];
  const res = buildHomeAttention([pFix, pReview, pPub, pDone, pCont], tasks, NOW);
  assert.deepEqual(res.items.map(i => i.kind), ['fix', 'review', 'publish']);
  assert.equal(res.counts.all, 3);
  assert.equal(res.counts.fix, 1);
  assert.equal(res.counts.review, 1);
  assert.equal(res.counts.publish, 1);

  const cont = selectContinueProjects([pFix, pReview, pPub, pDone, pCont], res.attentionProjectIds);
  assert.deepEqual(cont.map(p => p.id), ['p-rel', 'p-cont']);
}

// 4. Maps stage to next-action copy cleanly
{
  assert.equal(nextActionForStage('brief', true), '确认简报');
  assert.equal(nextActionForStage('script', true), '确认口播');
  assert.equal(nextActionForStage('preview', true), '审阅样片');
  assert.equal(nextActionForStage('package', false), 'Prepare package');
  assert.equal(nextActionForStage(null, true), '确认简报');
}

console.log('home-attention tests passed');
