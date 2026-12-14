import assert from 'node:assert/strict';

import { projectCompatibilityProjector, type LegacyContentProjectRecord } from './project-compatibility.projector.js';

const digest = 'a'.repeat(64);
const now = '2026-11-08T00:00:00.000Z';

function content(id: string, workspaceId = 'workspace-1', title = 'Same title'): LegacyContentProjectRecord {
  const revision = {
    id: `${id}-revision`, ordinal: 1, parentRevisionId: null,
    brief: { topic: title, objective: '', audience: '', coreArgument: '', angle: '', platforms: ['youtube'], language: 'zh-CN', format: 'video' },
    sourceIds: [], contentDigest: digest, productionDigest: digest, confirmedAt: now, createdAt: now
  };
  return {
    id, workspaceId, title, status: 'planning', currentStage: 'planning', generation: 1,
    headRevisionId: revision.id, confirmedRevisionId: revision.id,
    headRevision: revision, confirmedRevision: revision, sourceSnapshots: [], createdAt: now, updatedAt: now
  };
}

const legacy = projectCompatibilityProjector({
  workspaceId: 'workspace-1', requestedProjectId: 'content-1', role: 'editor', contentProjects: [content('content-1')]
});
assert.equal(legacy.compatibility.mode, 'legacy_1to1');
assert.equal(legacy.project?.id, 'content-1');
assert.deepEqual(legacy.contents.map((item) => item.id), ['content-1']);
assert.equal(legacy.project?.permissions.publish, false);

const sameTitleIsNotIdentity = projectCompatibilityProjector({
  workspaceId: 'workspace-1', requestedProjectId: 'project-1', role: 'owner',
  contentProjects: [content('content-2'), content('content-1')]
});
assert.equal(sameTitleIsNotIdentity.compatibility.mode, 'ambiguous');
assert.equal(sameTitleIsNotIdentity.project, null);
assert.deepEqual(sameTitleIsNotIdentity.contents.map((item) => item.id), ['content-1', 'content-2']);

const grouped = projectCompatibilityProjector({
  workspaceId: 'workspace-1', requestedProjectId: 'project-1', role: 'operator',
  contentProjects: [content('content-2'), content('content-1')],
  explicitProject: { id: 'project-1', name: 'Project', contentIds: ['content-2', 'content-1'], native: false, createdAt: now, updatedAt: now }
});
assert.equal(grouped.compatibility.mode, 'derived');
assert.deepEqual(grouped.contents.map((item) => item.id), ['content-1', 'content-2']);
assert.equal(grouped.project?.contentCount, 2);
assert.equal(grouped.project?.permissions.publish, true);

const groupedByAlias = projectCompatibilityProjector({
  workspaceId: 'workspace-1', requestedProjectId: 'content-1', role: 'owner',
  contentProjects: [content('content-2'), content('content-1')],
  explicitProject: {
    id: 'project-1', aliases: ['content-1'], name: 'Project', contentIds: ['content-2', 'content-1'],
    native: false, createdAt: now, updatedAt: now
  }
});
assert.equal(groupedByAlias.project?.id, 'project-1');
assert.equal(groupedByAlias.compatibility.mode, 'derived');
assert.equal(groupedByAlias.compatibility.warnings[0]?.code, 'PROJECT_ID_ALIAS_RESOLVED');

const crossWorkspace = projectCompatibilityProjector({
  workspaceId: 'workspace-1', requestedProjectId: 'content-1', role: 'owner', contentProjects: [content('content-1', 'workspace-2')]
});
assert.equal(crossWorkspace.compatibility.mode, 'orphaned');
assert.equal(crossWorkspace.compatibility.warnings[0]?.code, 'WORKSPACE_SCOPE_VIOLATION');

const broken = content('content-1');
broken.headRevision = null;
const orphaned = projectCompatibilityProjector({
  workspaceId: 'workspace-1', requestedProjectId: 'content-1', role: 'viewer', contentProjects: [broken]
});
assert.equal(orphaned.compatibility.mode, 'orphaned');
assert.equal(orphaned.project?.permissions.edit, false);

console.log('project compatibility projector tests passed');
