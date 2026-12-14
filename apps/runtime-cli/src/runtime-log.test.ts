import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { RuntimeFileLogger, readRuntimeLogTail } from './runtime-log.js';

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-log-'));
const logPath = join(tempDir, 'runtime.log');

try {
  const logger = new RuntimeFileLogger(logPath, null);
  logger.log('first message');
  logger.log('completed runtime task task_1');
  logger.error('failed runtime task task_2');

  const tail = await readRuntimeLogTail(logPath, 2);
  assert.equal(tail.includes('first message'), false);
  assert.equal(tail.includes('completed runtime task task_1'), true);
  assert.equal(tail.includes('failed runtime task task_2'), true);

  for (const line of tail.split('\n')) {
    const parsed = JSON.parse(line) as { timestamp: string; level: string; message: string };
    assert.equal(typeof parsed.timestamp, 'string');
    assert.ok(['info', 'error'].includes(parsed.level));
    assert.equal(typeof parsed.message, 'string');
  }

  assert.equal(await readRuntimeLogTail(join(tempDir, 'missing.log'), 10), '');
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

console.log('runtime log tests passed');
