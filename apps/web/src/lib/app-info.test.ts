import assert from 'node:assert/strict';
import { buildDownloadUrl, hasNewBuild, readAppInfo, type AppInfo } from './app-info.js';

const current: AppInfo = { version: '0.0.0', commit: 'abc123', buildId: 'old', builtAt: '2026-11-18T01:00:00Z' };
assert.equal(hasNewBuild(current, current), false);
// Local development can deploy new code without changing the package version.
assert.equal(hasNewBuild(current, { ...current, buildId: 'new', builtAt: '2026-11-18T02:00:00Z' }), true);
assert.equal(hasNewBuild(current, { ...current, buildId: 'stale', builtAt: '2026-11-17T02:00:00Z' }), false);
assert.equal(readAppInfo({ ...current, builtAt: 'invalid' }), null);
assert.equal(readAppInfo({ version: '2.0.0' }), null);
assert.equal(readAppInfo('<html>offline</html>'), null);
assert.deepEqual(readAppInfo(current), current);
assert.equal(buildDownloadUrl('MaxSocial-1.0.0-beta.11-arm64.dmg', ''), '/downloads/MaxSocial-1.0.0-beta.11-arm64.dmg');
assert.equal(
  buildDownloadUrl('MaxSocial-1.0.0-beta.11-arm64.dmg', 'https://cdn.example.com/maxsocial/downloads/'),
  'https://cdn.example.com/maxsocial/downloads/MaxSocial-1.0.0-beta.11-arm64.dmg'
);
console.log('App build detection passed');
