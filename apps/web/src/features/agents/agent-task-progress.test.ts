import assert from 'node:assert/strict';

import { buildChatProgressTimeline } from './agent-task-progress.js';

const baseEvent = {
  level: 'info',
  message: 'safe event',
  createdAt: '2026-07-15T00:00:00.000Z'
};
const timeline = buildChatProgressTimeline([
  {
    ...baseEvent,
    id: 'ignored',
    metadata: null
  },
  {
    ...baseEvent,
    id: 'commentary',
    metadata: {
      progress: true,
      category: 'commentary',
      kind: 'commentary',
      status: 'completed',
      label: 'I will inspect the source.',
      detail: null,
      itemId: 'commentary_1',
      durationMs: null
    }
  },
  {
    ...baseEvent,
    id: 'read-running',
    metadata: {
      progress: true,
      category: 'tool',
      kind: 'read',
      status: 'running',
      label: 'Read files',
      detail: 'source.md',
      itemId: 'read_1',
      durationMs: null
    }
  },
  {
    ...baseEvent,
    id: 'read-completed',
    metadata: {
      progress: true,
      category: 'tool',
      kind: 'read',
      status: 'completed',
      label: 'Read files',
      detail: 'source.md',
      itemId: 'read_1',
      durationMs: 350
    }
  }
]);

assert.equal(timeline.length, 2);
assert.equal(timeline[0]?.category, 'commentary');
assert.equal(timeline[1]?.status, 'completed');
assert.equal(timeline[1]?.durationMs, 350);

console.log('agent task progress tests passed');
