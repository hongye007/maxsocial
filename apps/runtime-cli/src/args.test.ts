import assert from 'node:assert/strict';

import { getFlag, getRepeatedFlag, parseArgs } from './args.js';

const parsed = parseArgs([
  'runtime',
  'register',
  '--api-url',
  'http://localhost:4000',
  '--name=Desk Runtime',
  '--capability',
  'mock_media_render',
  '--capability=voiceover',
  '--dry-run'
]);

assert.deepEqual(parsed.command, ['runtime', 'register']);
assert.equal(getFlag(parsed, 'api-url'), 'http://localhost:4000');
assert.equal(getFlag(parsed, 'name'), 'Desk Runtime');
assert.deepEqual(getRepeatedFlag(parsed, 'capability'), ['mock_media_render', 'voiceover']);
assert.equal(getFlag(parsed, 'dry-run'), 'true');

console.log('runtime cli args tests passed');
