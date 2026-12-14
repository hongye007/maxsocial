import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { removeBackgroundFlag, waitForRuntimePid } from './runtime-background.js';
import { writeRuntimePidFile } from './runtime-process.js';

assert.deepEqual(
  removeBackgroundFlag(['runtime', 'start', '--background', '--interval-ms', '1']),
  ['runtime', 'start', '--interval-ms', '1']
);

assert.deepEqual(
  removeBackgroundFlag(['runtime', 'start', '--background=true']),
  ['runtime', 'start']
);

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-background-'));
const pidPath = join(tempDir, 'runtime.pid');

try {
  await writeRuntimePidFile(pidPath, {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    runtimeId: 'runtime_1',
    configPath: join(tempDir, 'runtime.json'),
    logPath: join(tempDir, 'runtime.log')
  });

  const pidFile = await waitForRuntimePid(pidPath, 1000);
  assert.equal(pidFile.pid, process.pid);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

console.log('runtime background tests passed');
