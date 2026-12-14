import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  projectWorkspaceV1Schema,
  projectWorkspaceV1SchemaVersion,
  publicationViewSchema
} from '../dist/index.js';

const digest = 'a'.repeat(64);
const now = '2026-11-08T00:00:00.000Z';
const revision = {
  id: 'revision-1', ordinal: 1, parentRevisionId: null, contentDigest: digest,
  productionDigest: digest, sourceIds: [], confirmedAt: now, createdAt: now
};
const fixture = {
  schemaVersion: projectWorkspaceV1SchemaVersion,
  workspaceId: 'workspace-1',
  project: {
    id: 'project-1', name: 'Project', status: 'active', contentCount: 1,
    createdAt: now, updatedAt: now,
    permissions: { read: true, edit: true, execute: true, approve: true, publish: true, archive: true }
  },
  contents: [{
    id: 'content-1', projectId: 'project-1', name: 'Content', contentType: 'video', language: 'zh-CN',
    phase: 'planning', generation: 1, headRevision: revision, confirmedRevision: revision,
    brief: { topic: 'Topic', objective: '', audience: '', coreArgument: '', angle: '', platforms: [], language: 'zh-CN', creationPreset: null },
    productionSelection: null, sources: [], files: [],
    execution: { activeTaskId: null, tasks: [], historyHref: '/tasks' },
    approval: { overall: 'not_ready', subjects: [] }, channelPosts: [], blockers: [],
    nextActions: [{ id: 'edit', label: 'Edit', href: '/edit', enabled: true }],
    createdAt: now, updatedAt: now
  }],
  compatibility: { mode: 'legacy_1to1', sourceEntityType: 'ContentProject', sourceEntityIds: ['content-1'], warnings: [] },
  generation: 1, viewDigest: digest, generatedAt: now,
  links: { self: '/workspace', messages: '/messages', taskHistory: '/tasks', fileHistory: '/files', publicationHistory: '/publications', metrics: '/metrics' }
};

assert.deepEqual(projectWorkspaceV1Schema.parse(fixture), fixture);
assert.equal(projectWorkspaceV1Schema.safeParse({ ...fixture, schemaVersion: 'v2' }).success, false);
assert.equal(projectWorkspaceV1Schema.safeParse({ ...fixture, project: { ...fixture.project, id: '' } }).success, false);

const publication = {
  id: 'publication-1', sourceAttemptId: 'attempt-1', receiptSource: 'adapter', releaseUrl: 'https://example.com/post/1',
  externalId: null, publishedAt: now,
  versionPins: { contentRevisionId: 'revision-1', contentVersionId: null, fileVersionIds: ['file-version-1'], releaseSnapshotId: 'package-1' },
  metrics: { latestSnapshotId: null, latestSnapshotAt: null, snapshotCount: 0, href: '/metrics' }
};
assert.equal(publicationViewSchema.safeParse(publication).success, true);
assert.equal(publicationViewSchema.safeParse({ ...publication, releaseUrl: null }).success, false);
assert.equal(publicationViewSchema.safeParse({ ...publication, releaseUrl: 'http://example.com/post/1' }).success, false);

const corpus = JSON.parse(readFileSync(new URL('./fixtures/project-workspace-v1/two-content-two-channel.json', import.meta.url), 'utf8'));
const parsedCorpus = projectWorkspaceV1Schema.parse(corpus);
assert.equal(parsedCorpus.contents.length, 2);
assert.equal(parsedCorpus.contents[0].channelPosts.find((post) => post.channel.platform === 'douyin').state, 'published');
assert.equal(parsedCorpus.contents[0].channelPosts.find((post) => post.channel.platform === 'xiaohongshu').state, 'publishing');
assert.equal(parsedCorpus.contents[1].phase, 'brief_pending');
assert.ok(Buffer.byteLength(JSON.stringify(parsedCorpus)) < 256 * 1024, 'First-view fixture must stay within the response budget.');

console.log('project workspace v1 contract tests passed');
