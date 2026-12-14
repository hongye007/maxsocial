import assert from 'node:assert/strict';
import { queueOperationTitle } from './queue-operation-results';
const rows = [{ projectId: 'a', title: 'First work', task: null }, { projectId: 'b', title: 'Second work', task: null }];
assert.equal(queueOperationTitle(rows, { projectId: 'b' }), 'Second work', 'An absent sourceTaskId must not match an absent task on the first row.');
assert.equal(queueOperationTitle(rows, { projectId: 'missing' }), 'missing');
const retried = [{ projectId: 'a', title: 'First work', task: null }, { projectId: 'b', title: 'Second work', task: { id: 'replacement', lineage: [{ id: 'original' }, { id: 'replacement' }] } }];
assert.equal(queueOperationTitle(retried, { sourceTaskId: 'original' }), 'Second work', 'Refreshing the current attempt must retain the source work label.');
assert.equal(queueOperationTitle(retried, { sourceTaskId: 'unknown' }), 'unknown');
console.log('queue operation results preserve work identity before production and after retries');
