import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ensureUnifiedRuntimeHome, resolveDesktopRuntimeHome } from './runtime-home';
import { redactSensitiveText, validateSetupInput } from './runtime-validation';

validateSetupInput({
  apiUrl: 'http://localhost:4000',
  sessionToken: 'session-value',
  workspaceId: 'workspace-1'
});

assert.throws(
  () => validateSetupInput({ apiUrl: 'file:///tmp/api', sessionToken: 'token', workspaceId: 'workspace-1' }),
  /HTTP/
);
assert.equal(
  redactSensitiveText('failed --user-token msu_secret and mrt_another-secret'),
  'failed --user-token <redacted> and <redacted-token>'
);

// Unified runtime home resolution
assert.equal(
  resolveDesktopRuntimeHome('/tmp/app-user-data', {}, '/tmp/home-user'),
  '/tmp/home-user/.maxsocial'
);
assert.equal(
  resolveDesktopRuntimeHome('/tmp/app-user-data', { MAXSOCIAL_HOME: '/tmp/custom-home' }, '/tmp/home-user'),
  '/tmp/custom-home'
);
assert.equal(
  resolveDesktopRuntimeHome('/tmp/app-user-data', { MAXSOCIAL_DESKTOP_USER_DATA: '/tmp/app-user-data' }, '/tmp/home-user'),
  '/tmp/app-user-data/runtime'
);

// Migration from legacy desktop runtime dir into ~/.maxsocial
const scratch = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-home-'));
try {
  const legacyHome = join(scratch, 'legacy');
  const unifiedHome = join(scratch, 'unified');
  await mkdir(legacyHome, { recursive: true });
  await writeFile(join(legacyHome, 'runtime.json'), '{"runtimeId":"legacy-rt"}\n');
  await writeFile(join(legacyHome, 'providers.json'), '{"providers":[]}\n');

  const first = await ensureUnifiedRuntimeHome({ unifiedHome, legacyHome });
  assert.deepEqual(first.migratedFiles, ['runtime.json', 'providers.json']);
  assert.equal(await readFile(join(unifiedHome, 'runtime.json'), 'utf8'), '{"runtimeId":"legacy-rt"}\n');

  // If ~/.maxsocial/runtime.json already exists (e.g. CLI configured), never overwrite it.
  await writeFile(join(unifiedHome, 'runtime.json'), '{"runtimeId":"cli-rt"}\n');
  const second = await ensureUnifiedRuntimeHome({ unifiedHome, legacyHome });
  assert.deepEqual(second.migratedFiles, []);
  assert.equal(await readFile(join(unifiedHome, 'runtime.json'), 'utf8'), '{"runtimeId":"cli-rt"}\n');
} finally {
  await rm(scratch, { recursive: true, force: true });
}

console.log('desktop runtime manager tests passed');
