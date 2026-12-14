import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseProjectWorkspaceV1 } from './project-workspace.contract.js';

const fixtureUrl = new URL('../../../../packages/shared/tests/fixtures/project-workspace-v1/two-content-two-channel.json', import.meta.url);
const fixture = JSON.parse(readFileSync(fixtureUrl, 'utf8')) as unknown;
const parsed = parseProjectWorkspaceV1(fixture);

assert.equal(parsed.schemaVersion, 'maxsocial.project-workspace.v1');
assert.equal(parsed.project.contentCount, 2);
assert.equal(parsed.contents[0]?.channelPosts.length, 2);
assert.equal(parsed.contents[0]?.channelPosts[0]?.publication?.metrics.snapshotCount, 1);
assert.throws(() => parseProjectWorkspaceV1({ ...(fixture as Record<string, unknown>), schemaVersion: 'maxsocial.project-workspace.v2' }));

console.log('API project workspace fixture contract tests passed');
