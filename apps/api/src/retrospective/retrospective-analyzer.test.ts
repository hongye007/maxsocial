import assert from 'node:assert/strict';
import { analyzeRetrospectiveDeterministic } from './retrospective-analyzer.js';

// 1. Clean successful run -> optimal with zero proposals
const optimal = analyzeRetrospectiveDeterministic({
  projectTitle: 'AI 工作流提效实战',
  trigger: 'task_completed',
  templateSlug: 'opinion-faceless-tts',
  taskId: 'task_ok_1',
  taskKind: 'render',
  taskStatus: 'completed',
  taskDurationSec: 42,
  eventCount: 8,
  retryWarningCount: 0,
  scriptText: '90% 的团队都在错误使用 AI。\n真正拉开差距的，不是提示词长度。\n而是把高频动作固化成可复用流程。',
  videoDurationSec: 12.5,
  videoWidth: 1080,
  videoHeight: 1920,
  previewDurationSec: 12.5,
  qaVerdict: 'passed',
  qaIssues: []
});
assert.equal(optimal.verdict, 'optimal');
assert.equal(optimal.proposals.length, 0);
assert.equal(optimal.dimensions.script.status, 'good');
assert.equal(optimal.dimensions.video.status, 'good');
assert.equal(optimal.dimensions.process.status, 'good');

// 2. Cliché opening + long sentence + QA warning -> improvable with concrete proposals
const improvable = analyzeRetrospectiveDeterministic({
  projectTitle: '测试口播',
  trigger: 'task_completed',
  templateSlug: 'opinion-avatar-tts',
  taskId: 'task_imp_1',
  taskKind: 'render',
  taskStatus: 'completed',
  taskDurationSec: 68,
  scriptText:
    '大家好，今天给大家分享一个非常非常非常非常非常非常长而且一口气根本念不完的书面化超长句子。\n第二句同样是一个超过三十六个字并且没有合适停顿气口的复合长句子用来测试规则检测。',
  videoDurationSec: 20,
  videoWidth: 1080,
  videoHeight: 1920,
  previewDurationSec: 20,
  qaVerdict: 'warning',
  qaIssues: ['第 2 镜字幕超过安全边距']
});
assert.equal(improvable.verdict, 'improvable');
assert.ok(improvable.proposals.length >= 2);
assert.ok(improvable.proposals.some((p) => p.category === 'script'));
assert.ok(improvable.proposals.some((p) => p.category === 'visual'));

// 3. Failed task -> blocked with process recovery proposal
const blocked = analyzeRetrospectiveDeterministic({
  projectTitle: '失败测试',
  trigger: 'task_failed',
  taskId: 'task_fail_1',
  taskKind: 'render',
  taskStatus: 'failed',
  failureCode: 'execution_failed',
  failureReason: 'Artifact chunk 3/3 upload failed: timeout'
});
assert.equal(blocked.verdict, 'blocked');
assert.equal(blocked.dimensions.process.status, 'failed');
assert.ok(blocked.proposals.some((p) => p.category === 'process'));

console.log('retrospective-analyzer tests passed');
