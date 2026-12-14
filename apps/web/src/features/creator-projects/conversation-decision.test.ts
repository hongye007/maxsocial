import assert from 'node:assert/strict';
import { currentConversationDecision as current, type ConversationDecision, type DecisionMessage } from './conversation-decision';
const messages: DecisionMessage[] = [
  { id: 'idea', role: 'user', createdAt: '2026-11-18T01:00:00Z' },
  { id: 'draft1', role: 'assistant', createdAt: '2026-11-18T01:01:00Z' },
];
const first: ConversationDecision = { key: 'draft:1', messageId: 'draft1', createdAt: messages[1].createdAt, title: 'Approve' };
assert.equal(current([first], messages)?.key, first.key);
// Even with equal timestamps, a later user revision invalidates the previous card.
const feedback = { id: 'feedback', role: 'user', createdAt: messages[1].createdAt };
assert.equal(current([first], [...messages, feedback]), null);
const revised = { id: 'draft2', role: 'assistant', createdAt: '2026-11-18T01:02:00Z' };
const second = { ...first, key: 'draft:2', messageId: revised.id, createdAt: revised.createdAt };
assert.equal(current([first, second], [...messages, feedback, revised])?.key, second.key);
// Action receipts belong in history but must not block the next operation on that artifact.
assert.equal(current([second], [...messages, feedback, revised,
  { id: 'receipt', role: 'user', interaction: true, createdAt: '2026-11-18T01:03:00Z' }])?.key, second.key);
const video = { key: 'video:1', title: 'Review video', createdAt: '2026-11-18T01:04:00Z' };
assert.equal(current([first, second, video], [...messages, feedback, revised])?.key, video.key);
assert.equal(current([video], [...messages, { ...feedback, createdAt: '2026-11-18T01:05:00Z' }]), null);
assert.equal(current([{ ...first, messageId: 'deleted' }], messages), null);
assert.equal(current([{ ...video, createdAt: 'invalid' }], messages), null);
assert.equal(current([{ ...video, createdAt: feedback.createdAt }], [...messages, feedback]), null);
assert.equal(current([], []), null);
console.log('conversation decision chronology passed');
