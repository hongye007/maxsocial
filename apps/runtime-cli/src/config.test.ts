import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  loadRuntimeConfig,
  normalizeRuntimeCapabilities,
  resolveConfigPath,
  resolveLogPath,
  resolvePidPath,
  saveRuntimeConfig,
  toRuntimeStatus,
  type RuntimeConfig
} from './config.js';

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-config-'));
const configPath = join(tempDir, 'runtime.json');

try {
  assert.equal(
    resolveConfigPath({ MAXSOCIAL_RUNTIME_CONFIG: configPath }),
    configPath
  );
  assert.equal(
    resolveConfigPath({ MAXSOCIAL_HOME: tempDir }),
    join(tempDir, 'runtime.json')
  );
  assert.equal(
    resolveLogPath({ MAXSOCIAL_HOME: tempDir }),
    join(tempDir, 'runtime.log')
  );
  assert.equal(
    resolveLogPath({ MAXSOCIAL_RUNTIME_LOG: join(tempDir, 'custom.log') }),
    join(tempDir, 'custom.log')
  );
  assert.equal(
    resolvePidPath({ MAXSOCIAL_HOME: tempDir }),
    join(tempDir, 'runtime.pid')
  );
  assert.equal(
    resolvePidPath({ MAXSOCIAL_RUNTIME_PID: join(tempDir, 'custom.pid') }),
    join(tempDir, 'custom.pid')
  );

  const config: RuntimeConfig = {
    apiUrl: 'http://localhost:4000',
    runtimeToken: 'mrt_secret',
    runtimeId: 'runtime_1',
    workspaceId: 'workspace_1',
    name: 'Test Runtime',
    capabilities: ['mock_media_render']
  };

  await saveRuntimeConfig(config, configPath);
  assert.deepEqual(await loadRuntimeConfig(configPath), {
    ...config,
    capabilities: normalizeRuntimeCapabilities(config.capabilities)
  });

  const status = toRuntimeStatus(config, configPath);
  assert.equal(status.hasRuntimeToken, true);
  assert.equal(JSON.stringify(status).includes('mrt_secret'), false);
  assert.equal(status.configPath, configPath);
  assert.equal(typeof status.logPath, 'string');
  assert.equal(typeof status.pidPath, 'string');
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

console.log('runtime cli config tests passed');
