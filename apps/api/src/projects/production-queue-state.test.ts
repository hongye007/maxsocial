import assert from 'node:assert/strict';
import { productionQueueState } from './production-queue-state.js';
const base = { runtimeReady: true, released: false, packageReady: false, finalPending: false, confirmed: true };
assert.equal(productionQueueState(base), 'waiting');
assert.equal(productionQueueState({ ...base, confirmed: false }), 'blocked');
assert.equal(productionQueueState({ ...base, taskStatus: 'pending', runtimeReady: false }), 'blocked');
assert.equal(productionQueueState({ ...base, taskStatus: 'pending' }), 'waiting');
for (const taskStatus of ['running', 'claimed', 'cancel_requested']) assert.equal(productionQueueState({ ...base, taskStatus, released: true }), 'running');
for (const taskStatus of ['failed', 'interrupted', 'cancelled']) assert.equal(productionQueueState({ ...base, taskStatus, packageReady: true, released: true }), 'blocked');
assert.equal(productionQueueState({ ...base, taskStatus: 'completed', finalPending: true, packageReady: true }), 'review_ready');
assert.equal(productionQueueState({ ...base, packageReady: true }), 'publish_ready');
assert.equal(productionQueueState({ ...base, released: true, packageReady: true }), 'completed');
console.log('production queue state and stale-success priority tests passed');

assert.equal(productionQueueState({ ...base, confirmed: false, reviewRequired: true }), 'review_ready', 'An imported approved final with stale copy/package returns to review even without a render task.');
