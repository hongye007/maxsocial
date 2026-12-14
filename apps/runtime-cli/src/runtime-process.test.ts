import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  isProcessRunning,
  readRuntimePidFile,
  removeRuntimePidFile,
  writeRuntimePidFile,
  type RuntimePidFile
} from './runtime-process.js';

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-pid-'));
const pidPath = join(tempDir, 'runtime.pid');

try {
  const pidFile: RuntimePidFile = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    runtimeId: 'runtime_1',
    configPath: join(tempDir, 'runtime.json'),
    logPath: join(tempDir, 'runtime.log')
  };

  await writeRuntimePidFile(pidPath, pidFile);
  assert.deepEqual(await readRuntimePidFile(pidPath), pidFile);
  assert.equal(isProcessRunning(process.pid), true);

  await removeRuntimePidFile(pidPath);
  assert.equal(await readRuntimePidFile(pidPath), null);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

console.log('runtime process tests passed');
