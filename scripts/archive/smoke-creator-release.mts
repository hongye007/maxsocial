import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';

const api = process.env.API_URL ?? 'http://localhost:4000';
const root = await mkdtemp(join(tmpdir(), 'maxsocial-creator-release-'));
const videoPath = join(root, 'acceptance-final.mp4');
await promisify(execFile)('ffmpeg', [
  '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x2563eb:s=360x640:d=1',
  '-vf', 'format=yuv420p', '-r', '24', '-c:v', 'libx264', '-movflags', '+faststart', videoPath
]);
const video = await readFile(videoPath);
assert.ok(video.length > 1000);

type Session = { token: string; workspaceId: string };
let session: Session;
async function json(path: string, body?: unknown, expected = body === undefined ? 200 : 201, key?: string) {
  const response = await fetch(api + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(session?.token ? { authorization: `Bearer ${session.token}` } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(key ? { 'idempotency-key': key } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000)
  });
  const result = await response.json();
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(result)}`);
  return result;
}

const stamp = Date.now();
session = await json('/auth/register', {
  name: 'Creator release acceptance', email: `creator-release-${stamp}@example.com`,
  password: 'MaxSocial123!', workspaceName: `Creator release acceptance ${stamp}`
});
const workspaceId = session.workspaceId;
const intake = await json(`/workspaces/${workspaceId}/content-project-intakes`, {
  sources: [], startConversation: false, projectName: '运镜宣传片',
  briefDraft: {
    creationPreset: 'free-video-v1', topic: '运镜参考宣传片', objective: '展示运镜参考工具的核心操作与真实效果',
    audience: '短视频创作者', coreArgument: '用真实界面和成片对照，让运镜选择更直观。',
    angle: '从浏览运镜、复制提示词到生成宣传片，展示完整价值链。',
    outline: ['浏览运镜库', '选择并复制提示词', '展示生成结果'], platforms: ['youtube', 'tiktok'],
    format: 'video', language: 'zh-CN', constraints: ['只做本地验收，不执行外部发布'], openQuestions: []
  }
}, 201, randomUUID());
const projectId = intake.projectId;
const base = `/workspaces/${workspaceId}/content-projects/${projectId}`;
let context = await json(base + '/context');
await json(`${base}/revisions/${context.project.headRevisionId}/confirm`, {
  expectedGeneration: context.project.generation,
  expectedDigest: context.project.headRevision.contentDigest,
  reason: 'Creator release compatibility acceptance.'
}, 201, randomUUID());

const uploadForm = new FormData();
uploadForm.set('file', new Blob([video], { type: 'video/mp4' }), 'acceptance-final.mp4');
const uploadResponse = await fetch(`${api}${base}/library/uploads`, {
  method: 'POST', headers: { authorization: `Bearer ${session.token}`, 'idempotency-key': randomUUID() }, body: uploadForm,
  signal: AbortSignal.timeout(30000)
});
const uploaded = await uploadResponse.json();
assert.equal(uploadResponse.status, 201, JSON.stringify(uploaded));
const promoted = await json(base + '/library/actions', { action: 'promote_final', versionId: uploaded.versionId }, 201, randomUUID());
context = await json(base + '/context');
const final = context.files.find((item: { role: string; version: { id: string } }) => item.role === 'final_video' && item.version.id === promoted.fileVersionId);
assert.ok(final);
await json(base + '/review-decisions', {
  subject: 'file_version', id: final.version.id, action: 'approve', contentDigest: final.version.sha256,
  dependencyDigest: final.version.dependencyDigest, expectedContextDigest: context.viewDigest,
  expectedGeneration: context.project.generation, reason: 'Exact local acceptance final approved; no external release.'
}, 201, randomUUID());

let project = await json('/content-projects/generate-variants', { workspaceId, projectId, platforms: ['youtube', 'tiktok'] });
assert.equal(project.variants.length, 2);
for (const variant of project.variants) {
  assert.ok(variant.currentVersionId);
  await json('/content-variant-review', { workspaceId, variantId: variant.id, status: 'ready_for_review', expectedVersionId: variant.currentVersionId });
  await json('/content-variant-review', { workspaceId, variantId: variant.id, status: 'approved', expectedVersionId: variant.currentVersionId, reviewNote: 'Exact platform copy approved for local acceptance.' });
}
await json('/content-validations', { workspaceId, variantIds: project.variants.map((variant: { id: string }) => variant.id) });
let readiness = await json(`${base}/review-readiness`);
assert.equal(readiness.ready, true, JSON.stringify(readiness.blockers));
const packageInput = {
  workspaceId, projectId, variantIds: project.variants.map((variant: { id: string }) => variant.id),
  reviewDigest: readiness.digest, requestKey: randomUUID()
};
const firstPackage = await json('/publish-packages', packageInput);
assert.equal(firstPackage.status, 'ready');
assert.equal(firstPackage.title, '运镜参考宣传片');

const channels = [];
for (const platform of ['youtube', 'tiktok']) channels.push(await json('/channels', {
  workspaceId, platform, accountName: `${platform} acceptance only`, connectionMode: 'manual', publishingMode: 'manual_package'
}));
const handoffPath = `/workspaces/${workspaceId}/publish-packages/${firstPackage.id}/manual-handoff`;
let handoff = await json(handoffPath, {
  confirmation: 'PREPARE_MANUAL_HANDOFF', targets: channels.map((channel) => ({ platform: channel.platform, channelId: channel.id }))
});
const youtubeJob = handoff.targets.find((target: { platform: string }) => target.platform === 'youtube').job;
const tiktokJob = handoff.targets.find((target: { platform: string }) => target.platform === 'tiktok').job;
for (const job of [youtubeJob, tiktokJob]) await json(`/workspaces/${workspaceId}/publish-jobs/${job.id}/manual-handoff`, {
  confirmation: 'RECORD_MANUAL_HANDOFF', action: 'start', note: 'Local acceptance only; no native platform was opened.'
});
await json(`/workspaces/${workspaceId}/publish-jobs/${youtubeJob.id}/manual-handoff`, {
  confirmation: 'RECORD_MANUAL_HANDOFF', action: 'published', note: 'Operator-reported acceptance evidence only; no external upload.',
  releaseUrl: `https://evidence.invalid/maxsocial/${stamp}/youtube`, externalId: `ACCEPTANCE-${stamp}-YOUTUBE`
});
const metric = await json(`/workspaces/${workspaceId}/publish-jobs/${youtubeJob.id}/metrics`, {
  workspaceId, publishJobId: youtubeJob.id, impressions: 100, engagements: 12, clicks: 3, shares: 2, comments: 1, saves: 4,
  source: 'manual_acceptance', note: 'Synthetic local acceptance metric; not platform data.'
});

let aggregate = await json(`/workspaces/${workspaceId}/projects/${projectId}/workspace`);
assert.equal(aggregate.contents[0].phase, 'publishing');
assert.equal(aggregate.contents[0].channelPosts.filter((post: { publication: unknown }) => Boolean(post.publication)).length, 1);
assert.equal(aggregate.contents[0].channelPosts.find((post: { channel: { platform: string } }) => post.channel.platform === 'youtube').state, 'published');
assert.equal(aggregate.contents[0].channelPosts.find((post: { channel: { platform: string } }) => post.channel.platform === 'tiktok').state, 'publishing');

const youtube = project.variants.find((variant: { platform: string }) => variant.platform === 'youtube');
await json('/content-versions', {
  workspaceId, variantId: youtube.id, expectedVersionId: youtube.currentVersionId,
  title: `${youtube.title} v2`, body: `${youtube.body}\n\n本次重发保留旧链接与旧指标。`, editorNote: 'Republish acceptance revision.'
});
project = await json(`/workspaces/${workspaceId}/content-projects/${projectId}`);
const youtubeV2 = project.variants.find((variant: { platform: string }) => variant.platform === 'youtube');
await json('/content-variant-review', { workspaceId, variantId: youtubeV2.id, status: 'ready_for_review', expectedVersionId: youtubeV2.currentVersionId });
await json('/content-variant-review', { workspaceId, variantId: youtubeV2.id, status: 'approved', expectedVersionId: youtubeV2.currentVersionId, reviewNote: 'Republish copy exact-version approval.' });
readiness = await json(`${base}/review-readiness`);
assert.equal(readiness.ready, true, JSON.stringify(readiness.blockers));
const secondPackage = await json('/publish-packages', {
  workspaceId, projectId, variantIds: project.variants.map((variant: { id: string }) => variant.id),
  reviewDigest: readiness.digest, requestKey: randomUUID()
});
handoff = await json(`/workspaces/${workspaceId}/publish-packages/${secondPackage.id}/manual-handoff`, {
  confirmation: 'PREPARE_MANUAL_HANDOFF', targets: [{ platform: 'youtube', channelId: channels.find((channel) => channel.platform === 'youtube').id }]
});
const youtubeRetry = handoff.targets.find((target: { platform: string }) => target.platform === 'youtube').job;
await json(`/workspaces/${workspaceId}/publish-jobs/${youtubeRetry.id}/manual-handoff`, {
  confirmation: 'RECORD_MANUAL_HANDOFF', action: 'start', note: 'Local republish acceptance only.'
});
await json(`/workspaces/${workspaceId}/publish-jobs/${youtubeRetry.id}/manual-handoff`, {
  confirmation: 'RECORD_MANUAL_HANDOFF', action: 'published', note: 'Second operator-reported acceptance evidence only.',
  releaseUrl: `https://evidence.invalid/maxsocial/${stamp}/youtube-v2`, externalId: `ACCEPTANCE-${stamp}-YOUTUBE-V2`
});

aggregate = await json(`/workspaces/${workspaceId}/projects/${projectId}/workspace`);
assert.equal(aggregate.contents[0].phase, 'publishing');
const currentYoutube = aggregate.contents[0].channelPosts.find((post: { channel: { platform: string } }) => post.channel.platform === 'youtube');
assert.equal(currentYoutube.publication.sourceAttemptId, youtubeRetry.id);
const publishJobs = await json(`/workspaces/${workspaceId}/publish-jobs`);
const metrics = await json(`/workspaces/${workspaceId}/publish-metrics`);
assert.ok(publishJobs.some((job: { id: string; releaseUrl: string | null }) => job.id === youtubeJob.id && job.releaseUrl?.endsWith('/youtube')));
assert.ok(publishJobs.some((job: { id: string; releaseUrl: string | null }) => job.id === youtubeRetry.id && job.releaseUrl?.endsWith('/youtube-v2')));
assert.ok(metrics.some((snapshot: { id: string; publishJobId: string }) => snapshot.id === metric.id && snapshot.publishJobId === youtubeJob.id));
assert.equal(aggregate.contents[0].channelPosts.find((post: { channel: { platform: string } }) => post.channel.platform === 'tiktok').state, 'publishing');

const report = {
  status: 'passed', root, workspaceId, projectId, fileVersionId: final.version.id,
  packageIds: [firstPackage.id, secondPackage.id], publicationAttemptIds: [youtubeJob.id, youtubeRetry.id],
  pendingAttemptId: tiktokJob.id, metricId: metric.id, externalPublishing: false, paidModelCalls: 0,
  checks: [
    'managed creator intake and confirmed ContentRevision', 'temporary MP4 promoted and exact FileVersion approved',
    'deterministic two-platform ContentVersions with exact approvals', 'version-pinned PublishPackage',
    'one channel published while the other remains publishing', 'republish preserves old Publication and Metrics'
  ]
};
const web = process.env.WEB_URL;
if (web) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.addInitScript(({ token, workspaceId: id }) => {
      localStorage.setItem('maxsocial.authToken', token);
      localStorage.setItem('maxsocial.workspaceId', id);
    }, { token: session.token, workspaceId });
    await page.goto(`${web}/projects?projectId=${projectId}`);
    await expect(page.getByText('方向与简报', { exact: true })).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('发布与回执', { exact: true })).toBeVisible();
    await expect(page.getByText('1/2 个渠道已发布', { exact: true }).first()).toBeVisible();
    assert.deepEqual(pageErrors, []);
    await page.screenshot({ path: join(root, 'creator-workspace.png'), fullPage: true });
  } finally {
    await browser.close();
  }
}
await writeFile(join(root, 'acceptance.json'), JSON.stringify(report, null, 2));
console.log(`PASS managed creator release flow; evidence: ${root}`);
