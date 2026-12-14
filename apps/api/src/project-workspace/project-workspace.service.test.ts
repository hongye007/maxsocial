import assert from 'node:assert/strict';

import { projectWorkspaceV1Schema } from '@maxsocial/shared';

import { ProjectWorkspaceController } from './project-workspace.controller.js';
import { fileDependencyDigest } from '../creator-projects/creator-files.js';
import { contentVersionDependencyDigest } from '../projects/creator-release-compat.js';
import {
  createProjectWorkspaceV1,
  ProjectWorkspaceService,
  projectWorkspaceNextActions,
  projectWorkspaceQueryLimits
} from './project-workspace.service.js';

const digest = 'a'.repeat(64);
const now = new Date('2026-11-08T00:00:00.000Z');
const later = new Date('2026-11-08T01:00:00.000Z');
const revision = {
  id: 'revision-1', workspaceId: 'workspace-1', projectId: 'content-1', ordinal: 1,
  parentRevisionId: null, kind: 'content',
  brief: {
    topic: 'Topic', objective: 'Objective', audience: 'Audience', coreArgument: 'Argument', angle: 'Angle',
    platforms: ['douyin'], language: 'zh-CN', format: 'video', creationPreset: null
  },
  sourceIds: [], skillSelection: null, decisions: [], contentDigest: digest, productionDigest: digest,
  createdById: 'user-1', createdAt: now, confirmedById: 'user-1', confirmedAt: now
};
const snapshot = {
  workspaceId: 'workspace-1',
  requestedProjectId: 'content-1',
  explicitProject: null,
  projects: [{
    id: 'content-1', workspaceId: 'workspace-1', topicId: 'topic-1', title: 'Content', brief: null,
    status: 'planning', agentProfileId: null, agentMode: null, feedbackDecisionId: null,
    currentStage: 'planning', stageMetadata: null, contentGoal: 'trust', seriesId: null, plannedFor: null,
    contentHypothesis: null, archivedAt: null, archiveReason: null, archivePreviousStatus: null,
    generation: 1, headRevisionId: revision.id, confirmedRevisionId: revision.id,
    headRevision: revision, confirmedRevision: revision, sourceSnapshots: [], createdAt: now, updatedAt: now
  }],
  files: [], tasks: [], decisions: [], variants: [], packages: [], jobs: [], validations: [],
  productionSelections: new Map([['content-1', { value: null, warning: null }]])
};

const first = createProjectWorkspaceV1(snapshot as never, 'viewer', now);
const second = createProjectWorkspaceV1(snapshot as never, 'viewer', later);
assert.equal(first.viewDigest, second.viewDigest, 'generatedAt must not invalidate the business ETag.');
assert.notEqual(first.generatedAt, second.generatedAt);
assert.equal(first.project.permissions.read, true);
assert.equal(first.project.permissions.edit, false);
assert.equal(first.contents[0]?.headRevision.id, revision.id);
assert.equal(first.contents[0]?.execution.tasks.length, 0);
assert.equal(projectWorkspaceV1Schema.safeParse(first).success, true);
assert.deepEqual(projectWorkspaceQueryLimits, {
  contents: 100, sources: 50, files: 200, tasks: 20, eventsPerTask: 40, artifactsPerTask: 100,
  approvals: 200, variants: 200, channelPosts: 100, packages: 50, jobs: 200, auditEvents: 5000, metricsPerJob: 100, validations: 200,
  aggregateFiles: 2000, aggregateTasks: 1000, aggregateApprovals: 2000, aggregateVariants: 2000,
  aggregatePackages: 1000, aggregateJobs: 2000, aggregateValidations: 2000
});

function project(id: string, title: string, revisionId: string) {
  const contentRevision = { ...revision, id: revisionId, projectId: id };
  return {
    ...snapshot.projects[0], id, title, topicId: `topic-${id}`, headRevisionId: revisionId,
    confirmedRevisionId: revisionId, headRevision: contentRevision, confirmedRevision: contentRevision
  };
}

function fileReference(contentId: string) {
  return {
    id: `reference-${contentId}`, workspaceId: 'workspace-1', projectId: contentId,
    fileId: `file-${contentId}`, versionId: `file-version-${contentId}`, ownerKind: 'project', ownerKey: contentId,
    mode: 'pinned', role: 'final_video', createdAt: now,
    file: { id: `file-${contentId}`, defaultName: `${contentId}.mp4`, kind: 'video', headVersionId: `file-version-${contentId}` },
    version: {
      id: `file-version-${contentId}`, ordinal: 1, filename: `${contentId}.mp4`, contentType: 'video/mp4',
      byteSize: 10, sha256: digest, productionDigest: digest, media: {}, provenance: {}, taskId: `task-${contentId}`,
      runId: `run-${contentId}`, projectRevisionId: `revision-${contentId}`
    }
  };
}

function task(contentId: string) {
  return {
    id: `task-${contentId}`, projectId: contentId, kind: 'render', status: 'succeeded',
    projectRevisionId: `revision-${contentId}`, inputDigest: digest, rootTaskId: null, retryOfTaskId: null,
    runs: [{ id: `run-${contentId}`, status: 'succeeded', startedAt: now, completedAt: now }],
    events: [{ id: `event-${contentId}`, level: 'info', message: contentId, createdAt: now }],
    artifacts: [{ id: `artifact-${contentId}`, kind: 'video', filename: `${contentId}.mp4`, runId: `run-${contentId}`, fileVersion: { id: `file-version-${contentId}` } }]
  };
}

function release(contentId: string, platform: string) {
  return {
    id: `package-${contentId}`, workspaceId: 'workspace-1', contentId,
    contentRevisionId: `revision-${contentId}`, status: 'ready',
    packageItems: [{
      variantId: `variant-${contentId}`, variantVersionId: `content-version-${contentId}`,
      productionTaskId: `task-${contentId}`, platform, title: 'Same package title', body: contentId,
      reviewStatus: 'approved', manualChecklist: [], media: []
    }],
    resolvedFileVersionIdsByVariant: { [`variant-${contentId}`]: [`file-version-${contentId}`] },
    createdAt: now, updatedAt: now
  };
}

function publishJob(contentId: string, platform: string) {
  return {
    id: `job-${contentId}`, workspaceId: 'workspace-1', publishPackageId: `package-${contentId}`,
    channelId: `channel-${contentId}`, platform, targetAccount: contentId, provider: 'manual_handoff', status: 'published',
    rootJobId: null, retryOfJobId: null, failureReason: null, releaseUrl: `https://example.com/${contentId}`,
    externalId: null, publishedAt: now, createdAt: now, updatedAt: now,
    channel: { id: `channel-${contentId}`, platform, accountName: contentId, accountHandle: null },
    auditEvents: [{
      id: `audit-${contentId}`, action: 'publish_handoff.recorded', entityId: `job-${contentId}`,
      metadata: { evidenceSource: 'operator_reported' }, createdAt: now
    }],
    metricSnapshots: [{ id: `metric-${contentId}`, publishJobId: `job-${contentId}`, snapshotAt: now }]
  };
}

const contentA = 'content-a';
const contentB = 'content-b';
const multi = createProjectWorkspaceV1({
  workspaceId: 'workspace-1', requestedProjectId: contentA,
  explicitProject: {
    id: 'series-1', aliases: [contentA], name: 'Stable series project', contentIds: [contentB, contentA],
    native: false, createdAt: now, updatedAt: now
  },
  projects: [project(contentA, 'Same title', `revision-${contentA}`), project(contentB, 'Same title', `revision-${contentB}`)],
  files: [fileReference(contentA), fileReference(contentB)],
  tasks: [task(contentA), task(contentB)],
  decisions: [contentA, contentB].map((contentId) => ({
    id: `decision-${contentId}`, projectId: contentId, subjectType: 'file_version',
    fileVersionId: `file-version-${contentId}`, contentVersionId: null, action: 'approve', contentDigest: digest,
    dependencyDigest: digest, purpose: 'release', actorUserId: 'user-1', createdAt: now
  })),
  variants: [contentA, contentB].map((contentId) => ({
    id: `variant-${contentId}`, projectId: contentId, currentVersionId: `content-version-${contentId}`
  })),
  packages: [release(contentA, 'douyin'), release(contentB, 'youtube')],
  jobs: [publishJob(contentA, 'douyin'), publishJob(contentB, 'youtube')],
  validations: [],
  productionSelections: new Map([
    [contentA, { value: null, warning: null }],
    [contentB, { value: null, warning: null }]
  ])
} as never, 'owner', now);
assert.equal(multi.project.id, 'series-1');
assert.equal(multi.project.contentCount, 2);
assert.equal(multi.compatibility.mode, 'derived');
assert.equal(multi.compatibility.warnings.some((warning) => warning.code === 'PROJECT_ID_ALIAS_RESOLVED'), true);
assert.deepEqual(multi.contents.map((content) => content.id), [contentA, contentB]);
for (const content of multi.contents) {
  assert.deepEqual(content.files.map((file) => file.referenceId), [`reference-${content.id}`]);
  assert.deepEqual(content.execution.tasks.map((item) => item.id), [`task-${content.id}`]);
  assert.deepEqual(content.approval.subjects.map((item) => item.decisionId), [`decision-${content.id}`]);
  assert.equal(content.channelPosts.length, 1);
  assert.equal(content.channelPosts[0]?.contentId, content.id);
  assert.equal(content.channelPosts[0]?.publication?.metrics.latestSnapshotId, `metric-${content.id}`);
  assert.equal(content.channelPosts[0]?.publication?.versionPins.contentRevisionId, `revision-${content.id}`);
}
assert.notEqual(multi.contents[0]?.channelPosts[0]?.channel.platform, multi.contents[1]?.channelPosts[0]?.channel.platform);

const approvalContent = 'content-approval';
const approvalFile = fileReference(approvalContent);
const approvalVariants = ['youtube', 'tiktok'].map((platform) => ({
  id: `variant-${platform}`, projectId: approvalContent, currentVersionId: `version-${platform}`, platform
}));
const approvalCopyDependency = (platform: 'youtube' | 'tiktok') => contentVersionDependencyDigest({
  contentRevisionId: `revision-${approvalContent}`, platform, fileVersionIds: [approvalFile.version.id]
});
const approvalDecisions = [
  {
    id: 'decision-final', projectId: approvalContent, subjectType: 'file_version',
    fileVersionId: approvalFile.version.id, contentVersionId: null, action: 'approve', contentDigest: approvalFile.version.sha256,
    dependencyDigest: fileDependencyDigest(approvalFile.version as never, approvalFile.role), purpose: 'production_review', actorUserId: 'user-1', createdAt: now
  },
  {
    id: 'decision-youtube', projectId: approvalContent, subjectType: 'content_version',
    fileVersionId: null, contentVersionId: 'version-youtube', action: 'approve', contentDigest: digest,
    dependencyDigest: approvalCopyDependency('youtube'), purpose: 'release_copy_review', actorUserId: 'user-1', createdAt: now
  }
];
const partialApproval = createProjectWorkspaceV1({
  ...snapshot,
  requestedProjectId: approvalContent,
  projects: [project(approvalContent, 'Approval content', `revision-${approvalContent}`)],
  files: [approvalFile], variants: approvalVariants, decisions: approvalDecisions,
  productionSelections: new Map([[approvalContent, { value: null, warning: null }]])
} as never, 'owner', now);
assert.equal(partialApproval.contents[0]?.approval.overall, 'stale', 'one approved platform must not approve the whole content.');
const completeApproval = createProjectWorkspaceV1({
  ...snapshot,
  requestedProjectId: approvalContent,
  projects: [project(approvalContent, 'Approval content', `revision-${approvalContent}`)],
  files: [approvalFile], variants: approvalVariants,
  decisions: [...approvalDecisions, {
    id: 'decision-tiktok', projectId: approvalContent, subjectType: 'content_version',
    fileVersionId: null, contentVersionId: 'version-tiktok', action: 'approve', contentDigest: digest,
    dependencyDigest: approvalCopyDependency('tiktok'), purpose: 'release_copy_review', actorUserId: 'user-1', createdAt: now
  }],
  productionSelections: new Map([[approvalContent, { value: null, warning: null }]])
} as never, 'owner', now);
assert.equal(completeApproval.contents[0]?.approval.overall, 'approved');
const replacementFile = {
  ...approvalFile,
  versionId: 'file-version-replacement',
  file: { ...approvalFile.file, headVersionId: 'file-version-replacement' },
  version: { ...approvalFile.version, id: 'file-version-replacement', ordinal: 2 }
};
const replacementApproval = createProjectWorkspaceV1({
  ...snapshot,
  requestedProjectId: approvalContent,
  projects: [project(approvalContent, 'Approval content', `revision-${approvalContent}`)],
  files: [replacementFile], variants: approvalVariants,
  decisions: [
    {
      id: 'decision-replacement-final', projectId: approvalContent, subjectType: 'file_version',
      fileVersionId: replacementFile.version.id, contentVersionId: null, action: 'approve', contentDigest: replacementFile.version.sha256,
      dependencyDigest: fileDependencyDigest(replacementFile.version as never, replacementFile.role), purpose: 'production_review', actorUserId: 'user-1', createdAt: later
    },
    ...approvalDecisions.slice(1),
    {
      id: 'decision-tiktok', projectId: approvalContent, subjectType: 'content_version',
      fileVersionId: null, contentVersionId: 'version-tiktok', action: 'approve', contentDigest: digest,
      dependencyDigest: approvalCopyDependency('tiktok'), purpose: 'release_copy_review', actorUserId: 'user-1', createdAt: now
    }
  ],
  productionSelections: new Map([[approvalContent, { value: null, warning: null }]])
} as never, 'owner', later);
assert.equal(replacementApproval.contents[0]?.approval.overall, 'stale', 'replacing the final must stale platform approvals bound to the old FileVersion.');

const groupedProjects = [
  project(contentB, 'Same title', `revision-${contentB}`),
  project(contentA, 'Same title', `revision-${contentA}`)
].map((item) => ({ ...item, seriesId: 'series-1' }));
const projectQueries: Array<Record<string, unknown>> = [];
const groupedTx = {
  contentSeries: {
    findFirst: async ({ where }: { where: { id: string } }) => where.id === 'series-1'
      ? { id: 'series-1', workspaceId: 'workspace-1', name: 'Series project', createdAt: now, updatedAt: now }
      : null
  },
  contentProject: {
    findFirst: async ({ where }: { where: { id: string } }) => groupedProjects.find((item) => item.id === where.id) ?? null,
    findMany: async (query: Record<string, unknown>) => { projectQueries.push(query); return groupedProjects; }
  },
  fileReference: { findMany: async () => [] },
  agentTask: { findMany: async () => [] },
  reviewDecision: { findMany: async () => [] },
  contentVariant: { findMany: async () => [] },
  publishPackage: { findMany: async () => [] },
  contentValidation: { findMany: async () => [] },
  skillVersion: { findMany: async () => [] },
  templateVersion: { findMany: async () => [] }
};
const groupedService = new ProjectWorkspaceService(
  { $transaction: async (callback: (tx: unknown) => unknown) => callback(groupedTx) } as never,
  { requireMembership: async () => ({ role: 'owner' }) } as never
);
const groupedWorkspace = await groupedService.getWorkspace('user-1', 'workspace-1', contentA);
assert.equal(groupedWorkspace.project.id, 'series-1');
assert.deepEqual(groupedWorkspace.contents.map((content) => content.id), [contentA, contentB]);
assert.equal(groupedWorkspace.compatibility.warnings[0]?.code, 'PROJECT_ID_ALIAS_RESOLVED');
assert.deepEqual(projectQueries[0]?.where, { workspaceId: 'workspace-1', seriesId: 'series-1' });
assert.deepEqual(projectQueries[0]?.orderBy, { id: 'asc' });
assert.equal(projectQueries[0]?.take, 101);

const overflowingService = new ProjectWorkspaceService(
  {
    $transaction: async (callback: (tx: unknown) => unknown) => callback({
      ...groupedTx,
      contentProject: { ...groupedTx.contentProject, findMany: async () => Array.from({ length: 101 }, (_, index) => ({ ...groupedProjects[0], id: `content-${index}` })) }
    })
  } as never,
  { requireMembership: async () => ({ role: 'owner' }) } as never
);
await assert.rejects(
  () => overflowingService.getWorkspace('user-1', 'workspace-1', 'series-1'),
  /PROJECT_WORKSPACE_QUERY_LIMIT_EXCEEDED:contents:100/
);

const crossContentFileService = new ProjectWorkspaceService(
  {
    $transaction: async (callback: (tx: unknown) => unknown) => callback({
      ...groupedTx,
      fileReference: {
        findMany: async () => [{
          ...fileReference(contentA),
          version: {
            ...fileReference(contentA).version,
            fileId: `file-${contentB}`,
            workspaceId: 'workspace-1',
            projectRevision: { projectId: contentB, workspaceId: 'workspace-1' }
          },
          file: { ...fileReference(contentA).file, workspaceId: 'workspace-1' }
        }]
      }
    })
  } as never,
  { requireMembership: async () => ({ role: 'owner' }) } as never
);
await assert.rejects(
  () => crossContentFileService.getWorkspace('user-1', 'workspace-1', 'series-1'),
  /PROJECT_WORKSPACE_BINDING_INVALID:FileReference/
);

const crossContentPackageService = new ProjectWorkspaceService(
  {
    $transaction: async (callback: (tx: unknown) => unknown) => callback({
      ...groupedTx,
      contentVariant: {
        findMany: async () => [
          { id: `variant-${contentA}`, projectId: contentA, workspaceId: 'workspace-1', currentVersionId: `content-version-${contentA}` },
          { id: `variant-${contentB}`, projectId: contentB, workspaceId: 'workspace-1', currentVersionId: `content-version-${contentB}` }
        ]
      },
      publishPackage: {
        findMany: async () => [{
          id: 'package-cross-content', workspaceId: 'workspace-1', projectId: contentA, status: 'ready',
          packageItems: release(contentB, 'youtube').packageItems, createdAt: now, updatedAt: now
        }]
      }
    })
  } as never,
  { requireMembership: async () => ({ role: 'owner' }) } as never
);
await assert.rejects(
  () => crossContentPackageService.getWorkspace('user-1', 'workspace-1', 'series-1'),
  /PROJECT_WORKSPACE_BINDING_INVALID:PublishPackage/
);

let queried = false;
const deniedService = new ProjectWorkspaceService(
  { $transaction: async () => { queried = true; } } as never,
  { requireMembership: async () => { throw new Error('denied'); } } as never
);
await assert.rejects(() => deniedService.getWorkspace('user-1', 'workspace-1', 'content-1'), /denied/);
assert.equal(queried, false, 'Workspace membership is checked before aggregate data is queried.');

const headers = new Map<string, string>();
let status = 200;
const response = {
  setHeader(name: string, value: string) { headers.set(name, value); },
  status(value: number) { status = value; return this; }
};
const controller = new ProjectWorkspaceController(
  { requireSession: async () => ({ userId: 'user-1' }) } as never,
  { getWorkspace: async () => first } as never
);
const unchanged = await controller.getWorkspace(
  {} as never, response as never, 'workspace-1', 'content-1', `"${first.viewDigest}"`
);
assert.equal(status, 304);
assert.equal(unchanged, undefined);
assert.equal(headers.get('ETag'), `"${first.viewDigest}"`);
assert.equal(headers.get('Cache-Control'), 'private, no-cache');

assert.equal(projectWorkspaceNextActions('workspace-1', 'content-1', 'brief_pending', null)[0]?.id, 'confirm_brief');
assert.equal(projectWorkspaceNextActions('workspace-1', 'content-1', 'release_preparation', null)[0]?.href, '/publishing?workId=content-1');
assert.equal(projectWorkspaceNextActions('workspace-1', 'content-1', 'published', null)[0]?.href, '/analytics?workId=content-1');
assert.equal(projectWorkspaceNextActions('workspace-1', 'content-1', 'planning', 'task-1')[0]?.id, 'view_active_task');

console.log('project workspace aggregate and ETag tests passed');
