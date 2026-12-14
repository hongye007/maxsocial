import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { decodeProjectWorkspaceV1 } from './project-workspace-api';

const fixtureUrl = new URL('../../../../../packages/shared/tests/fixtures/project-workspace-v1/two-content-two-channel.json', import.meta.url);
const fixture = JSON.parse(readFileSync(fixtureUrl, 'utf8')) as unknown;
const decoded = decodeProjectWorkspaceV1(fixture);

assert.equal(decoded.project.contentCount, 2);
assert.equal(decoded.contents[0]?.channelPosts.find((post) => post.channel.platform === 'douyin')?.state, 'published');
assert.equal(decoded.contents[0]?.channelPosts.find((post) => post.channel.platform === 'xiaohongshu')?.state, 'publishing');
assert.throws(() => decodeProjectWorkspaceV1({ ...(fixture as Record<string, unknown>), schemaVersion: 'unknown' }));
assert.throws(() => decodeProjectWorkspaceV1({ ...(fixture as Record<string, unknown>), extraClientJoin: true }));

console.log('Web project workspace decoder fixture tests passed');
