import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '../packages/db/dist/index.js';
import { runRuntimeTick } from '../apps/runtime-cli/src/runtime-runner.js';

const api = process.env.API_URL ?? 'http://127.0.0.1:55576';
const db = new PrismaClient();
const directory = await mkdtemp(join(tmpdir(), 'maxsocial-alignment-smoke-'));
const stamp = randomUUID();
async function call(path: string, token?: string, body?: unknown, status = body === undefined ? 200 : 201, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(api + path, { method,
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...(token ? { authorization: 'Bearer ' + token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000) });
  const result = await response.json(); assert.equal(response.status, status, path + ': ' + JSON.stringify(result)); return result;
}
async function upload(root: string, token: string, name: string) {
  const form = new FormData(); form.set('file', new Blob([await readFile(join(directory, name))]), name);
  const response = await fetch(api + root + '/library/uploads', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'idempotency-key': randomUUID() }, body: form });
  const result = await response.json(); assert.equal(response.status, 201, JSON.stringify(result)); return result;
}
try {
  const owner = await call('/auth/register', undefined, { name: 'Alignment smoke', email: `align-${stamp}@example.com`, password: randomUUID(), workspaceName: 'Isolated alignment smoke' });
  const outsider = await call('/auth/register', undefined, { name: 'Alignment outsider', email: `align-out-${stamp}@example.com`, password: randomUUID(), workspaceName: 'Isolated alignment outsider' });
  const intake = await call(`/workspaces/${owner.workspaceId}/content-project-intakes`, owner.token, { sources: [], startConversation: true,
    briefDraft: { topic: '字幕对齐烟测', objective: '验证配音后的版本链', audience: '测试', coreArgument: '生成真实新版视频', platforms: ['youtube', 'tiktok'], format: 'video' } });
  const root = `/workspaces/${owner.workspaceId}/content-projects/${intake.projectId}`;
  const context = await call(root + '/context', owner.token);
  await call(root + `/revisions/${context.project.headRevisionId}/confirm`, owner.token,
    { expectedGeneration: context.project.generation, expectedDigest: context.project.headRevision.contentDigest, reason: 'Isolated alignment smoke fixture' });
  execFileSync('say', ['-v', 'Tingting', '-o', join(directory, 'voice.aiff'), '今天测试字幕和配音同步。新版视频已经准备好供你审阅。']);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(directory, 'voice.aiff'), '-c:a', 'libmp3lame', join(directory, 'voice.mp3')]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', '10', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(directory, 'sample.mp4')]);
  const { writeFile } = await import('node:fs/promises');
  await writeFile(join(directory, 'sample.srt'), '1\n00:00:00,000 --> 00:00:05,000\n今天测试字幕和配音同步。\n\n2\n00:00:05,000 --> 00:00:10,000\n新版视频已经准备好供你审阅。\n');
  const video = await upload(root, owner.token, 'sample.mp4');
  const audio = await upload(root, owner.token, 'voice.mp3');
  const subtitle = await upload(root, owner.token, 'sample.srt');
  await call(root + '/library/actions', owner.token, { action: 'conversation_video', versionId: video.versionId, visible: true });
  const project = await db.contentProject.findUniqueOrThrow({ where: { id: intake.projectId } });
  const conversationId = (project.stageMetadata as { primaryConversationId: string }).primaryConversationId;
  const provenance = { importKind: 'narration_full', sampleVersionId: video.versionId, sourceVersionId: subtitle.versionId };
  const originalAudio = await db.fileVersion.findUniqueOrThrow({ where: { id: audio.versionId } });
  const { id: originalAudioId, createdAt: _createdAt, ...audioFields } = originalAudio;
  const fixtureAudio = await db.fileVersion.create({ data: { ...audioFields, ordinal: originalAudio.ordinal + 1,
    parentVersionId: originalAudioId, provenance: { ...(originalAudio.provenance as object), ...provenance } } });
  audio.versionId = fixtureAudio.id;
  await db.file.update({ where: { id: audio.fileId }, data: { headVersionId: fixtureAudio.id } });
  await db.fileReference.create({ data: { workspaceId: owner.workspaceId, projectId: intake.projectId, fileId: audio.fileId,
    versionId: fixtureAudio.id, role: 'library_upload', ownerKey: 'project:' + intake.projectId, mode: 'pinned' } });
  await db.agentConversationMessage.create({ data: { workspaceId: owner.workspaceId, conversationId, role: 'assistant', content: 'Isolated real speech fixture',
    metadata: { automated: true, voicePreview: { ...provenance, versionId: audio.versionId, fileId: audio.fileId, filename: 'voice.mp3' } } } });
  const alignPath = root + `/voice-previews/${audio.versionId}/align`;
  const alignBody = { confirmation: 'ALIGN_APPROVED_NARRATION' };
  await call(alignPath, owner.token, alignBody, 409);
  await call(root + `/voice-previews/${audio.versionId}/approve`, owner.token, { confirmation: 'APPROVE_VOICE_PREVIEW' });
  await call(alignPath, owner.token, alignBody, 409);
  await call(alignPath, outsider.token, alignBody, 403);
  const runtime = await call('/agent-runtimes', owner.token, { workspaceId: owner.workspaceId, name: 'Alignment smoke Runtime', provider: 'local-mock',
    capabilities: ['creator_contract_v1', 'conversation_alignment_v1', 'render', 'task_lease_v1'] });
  const queued = await Promise.all([call(alignPath, owner.token, alignBody), call(alignPath, owner.token, alignBody)]);
  assert.equal(queued[0].taskId, queued[1].taskId);
  const taskId = queued[0].taskId;
  const denied = await fetch(api + `/runtime/tasks/${taskId}/alignment-inputs/${video.versionId}/content`, { headers: { authorization: 'Bearer ' + runtime.token } });
  assert.equal(denied.status, 403);
  const rendered = await runRuntimeTick({ apiUrl: api, workspaceId: owner.workspaceId, runtimeId: runtime.runtime.id, runtimeToken: runtime.token,
    name: 'Alignment smoke Runtime', capabilities: ['render'] }, { providerManifest: [], executionTimeoutMs: 900000 });
  assert.equal(rendered.status, 'completed', JSON.stringify(rendered)); assert.equal(rendered.taskId, taskId);
  const after = await call(root + '/messages', owner.token);
  assert.equal(after.alignment.status, 'completed');
  assert.notEqual(after.conversationVideo.versionId, video.versionId);
  assert.equal(after.conversationVideo.review, null);
  assert.equal(after.conversationVideo.versionId, after.alignment.videoVersionId);
  const output = await db.fileVersion.findUniqueOrThrow({ where: { id: after.alignment.videoVersionId } });
  assert.equal((output.provenance as { conversationAlignment: { voiceVersionId: string } }).conversationAlignment.voiceVersionId, audio.versionId);
  assert.equal(await db.fileVersion.count({ where: { taskId } }), 6);
  assert.equal((await call(alignPath, owner.token, alignBody)).taskId, taskId);
  assert.ok(await db.fileVersion.findUnique({ where: { id: video.versionId } }));
  assert.equal(await db.publishPackage.count({ where: { workspaceId: owner.workspaceId } }), 0);
  const prepare = root + `/video-versions/${output.id}/prepare-release`, prepareBody = { confirmation: 'PREPARE_RELEASE_WITHOUT_PUBLISHING' };
  await call(prepare, owner.token, prepareBody, 409);
  await call(prepare, outsider.token, prepareBody, 403);
  await db.workspaceMember.create({ data: { workspaceId: owner.workspaceId, userId: outsider.userId, role: 'viewer' } });
  await call(prepare, outsider.token, prepareBody, 403);
  await call(root + '/library/actions', owner.token, { action: 'review_conversation_video', versionId: output.id, decision: 'approved', note: 'Isolated release smoke approval' });
  const releases = await Promise.all([call(prepare, owner.token, prepareBody), call(prepare, owner.token, prepareBody)]);
  assert.equal(releases[0].packageId, releases[1].packageId);
  const released = await call(root + '/messages', owner.token);
  assert.equal(released.release.current, true); assert.equal(released.release.jobs.length, 2);
  const pkg = await db.publishPackage.findUniqueOrThrow({ where: { id: releases[0].packageId }, include: { jobs: true } });
  assert.equal(pkg.status, 'draft');
  assert.ok(pkg.jobs.every(job => job.provider === 'project_release_hold' && job.status === 'scheduled' && !job.publishedAt && !job.releaseUrl && !job.externalId && !job.channelId));
  const items = pkg.packageItems as Array<{ variantId: string; variantVersionId: string; title: string; reviewStatus: string; media: Array<{ fileVersionId: string; sha256: string }> }>;
  assert.ok(items.every(item => item.reviewStatus === 'draft' && item.media[0].fileVersionId === output.id && item.media[0].sha256 === output.sha256));
  assert.equal(await db.reviewDecision.count({ where: { projectId: intake.projectId, fileVersionId: output.id, action: 'approve' } }), 1);
  assert.equal(await db.reviewDecision.count({ where: { projectId: intake.projectId, subjectType: 'content_version' } }), 0);
  const jobRoot = `/workspaces/${owner.workspaceId}/publish-jobs/${pkg.jobs[0].id}`;
  await call(jobRoot + '/external-delivery/run', owner.token, { confirmation: 'RUN_EXTERNAL_DELIVERY' }, 400);
  await call(jobRoot, owner.token, { releaseUrl: 'https://example.com/fake-release' }, 400, 'PATCH');
  await call(jobRoot + '/retry', owner.token, { runImmediately: true }, 400);
  await call('/publish-jobs', owner.token, { workspaceId: owner.workspaceId, publishPackageId: pkg.id, runImmediately: true }, 400);
  const frozen = JSON.stringify(pkg.packageItems);
  const copy = await db.contentVersion.create({ data: { variantId: items[0].variantId, title: 'New unapproved copy', body: 'Changed copy for stale-package verification' } });
  await db.contentVariant.update({ where: { id: items[0].variantId }, data: { currentVersionId: copy.id, title: copy.title, body: copy.body } });
  assert.equal((await call(root + '/messages', owner.token)).release.current, false);
  assert.equal(JSON.stringify((await db.publishPackage.findUniqueOrThrow({ where: { id: pkg.id } })).packageItems), frozen);
  await call(root + '/messages', owner.token, { content: '请调整这个视频', respond: false, clientMessageId: randomUUID(), videoReviewVersionId: output.id });
  await call(prepare, owner.token, prepareBody, 409);
  assert.equal(await db.publishJob.count({ where: { workspaceId: owner.workspaceId, status: { in: ['publishing', 'published'] } } }), 0);
  console.log(JSON.stringify({ status: 'passed', projectId: intake.projectId, taskId, videoVersionId: output.id, media: output.media,
    checks: ['approval required', 'offline Runtime visible', 'workspace isolation', 'concurrent start deduplicated', 'unclaimed input denied',
      'real audio-aligned FFmpeg render', 'six immutable artifacts', 'new video awaiting review', 'exact voice provenance', 'original video retained', 'completed job reused',
      'video review required for release', 'viewer and outsider denied', 'concurrent package deduplication', 'two held tasks', 'exact media and copy pins', 'copy not auto-approved',
      'all delivery and mock paths blocked', 'copy edit marks snapshot historical', 'frozen package retained', 'video feedback blocks preparation'], packageId: pkg.id, paidCalls: 0, externalPublishing: false }));
} finally { await db.$disconnect(); await rm(directory, { recursive: true, force: true }); }
