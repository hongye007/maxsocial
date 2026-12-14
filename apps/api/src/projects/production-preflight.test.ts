import assert from 'node:assert/strict';
import { assessProductionRuntimes } from './production-preflight.js';

const now = Date.now();
const runtime = {
  id: 'runtime', name: 'Test', status: 'online', disabledAt: null,
  lastHeartbeatAt: new Date(now), capabilities: ['render', 'task_lease_v1'],
  providerManifest: [{ providerId: 'hyperframes', configured: true, capabilities: ['render'], credentialMode: 'none', settingKeys: [] }]
};
assert.equal(assessProductionRuntimes([], 'render', now).ready, false);
assert.equal(assessProductionRuntimes([runtime], 'render', now).ready, true);
for (const patch of [
  { capabilities: ['render'] },
  { status: 'disabled' }, { disabledAt: new Date(now) }, { lastHeartbeatAt: null },
  { lastHeartbeatAt: new Date(now - 120001) }, { providerManifest: [] },
  { providerManifest: [{ providerId: 'hyperframes', configured: false, capabilities: ['render'] }] }
]) assert.equal(assessProductionRuntimes([{ ...runtime, ...patch }], 'render', now).ready, false);
assert.equal(assessProductionRuntimes([runtime], 'voiceover', now).ready, false);
assert.equal(assessProductionRuntimes([
  { ...runtime, lastHeartbeatAt: new Date(now - 120001) },
  { ...runtime, id: 'fresh', providerManifest: [] }
], 'render', now).ready, false, 'readiness cannot combine provider and heartbeat across machines');
assert.equal(assessProductionRuntimes([{ ...runtime, capabilities: [], providerManifest: [{ providerId: 'hyperframes', configured: true, capabilities: [] }] }], 'render', now).ready, false);
assert.equal(assessProductionRuntimes([{ ...runtime, capabilities: ['voiceover'], providerManifest: [{ providerId: 'doubao_voice', configured: true, capabilities: ['voiceover'], credentialMode: 'local_env', credentialAvailable: false }] }], 'voiceover', now).ready, false);
console.log('production Runtime preflight tests passed');
