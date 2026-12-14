import assert from 'node:assert/strict';

import { desktopRuntimeConnectionAction, runtimeUnavailableReason } from './runtime-connection';

const base = {
  configured: true,
  running: true,
  pid: 12,
  workspaceId: 'workspace-1',
  apiUrl: 'http://localhost:4001',
  providers: []
};

assert.equal(desktopRuntimeConnectionAction({ ...base, configured: false }, { apiUrl: 'http://localhost:4001', workspaceId: 'workspace-1' }), 'setup');
assert.equal(desktopRuntimeConnectionAction({ ...base, running: false }, { apiUrl: 'http://localhost:4001/', workspaceId: 'workspace-1' }), 'start');
assert.equal(desktopRuntimeConnectionAction(base, { apiUrl: 'http://localhost:4001', workspaceId: 'workspace-1' }), 'wait');
assert.equal(desktopRuntimeConnectionAction(base, { apiUrl: 'http://localhost:4000', workspaceId: 'workspace-1' }), 'switch');
assert.equal(desktopRuntimeConnectionAction(base, { apiUrl: 'http://localhost:4001', workspaceId: 'workspace-2' }), 'switch');
assert.match(runtimeUnavailableReason(['runtime_heartbeat_stale'], true), /心跳/);
assert.match(runtimeUnavailableReason(['missing_capability:project_copilot'], false), /executor/);

console.log('creator Runtime connection tests passed');
