import assert from 'node:assert/strict';
import { buildConversationTimeline, type ConversationTimelineMessage } from './conversation-timeline';

const message = (id: string, createdAt: string): ConversationTimelineMessage => ({
  id,
  role: 'user',
  content: id,
  createdAt,
  taskId: null,
  automated: false,
});

const timeline = buildConversationTimeline([
  message('old-message', '2026-11-14T00:00:00.000Z'),
  message('new-message', '2026-11-14T00:03:00.000Z'),
], {
  alignment: { taskId: 'alignment-task', createdAt: '2026-11-14T00:01:00.000Z' },
  release: { packageId: 'release-package', createdAt: '2026-11-14T00:02:00.000Z' },
});

assert.deepEqual(timeline.map(item => item.id), [
  'old-message',
  'conversation-alignment:alignment-task',
  'conversation-release:release-package',
  'new-message',
]);
assert.equal(timeline[1].timelineCard, 'alignment');
assert.equal(timeline[2].timelineCard, 'release');
console.log('conversation timeline keeps new messages after historical workflow cards');
