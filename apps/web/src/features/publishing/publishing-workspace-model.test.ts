import assert from 'node:assert/strict';

import type { ContentProjectRecord, PublishJobRecord, PublishPackageRecord } from '../../lib/api/client';
import { buildPublishingWorks, publishingWorkspaceStage } from './publishing-workspace-model';

const project = {
  id: 'work-1',
  status: 'approved',
  updatedAt: '2026-11-07T01:00:00.000Z',
  variants: [{ platform: 'douyin' }, { platform: 'xiaohongshu' }],
  topic: { title: 'Project A', targetPlatforms: ['douyin', 'xiaohongshu'] },
  series: null
} as ContentProjectRecord;

const oldPackage = {
  id: 'package-old',
  projectId: project.id,
  status: 'archived',
  createdAt: '2026-11-06T01:00:00.000Z',
  updatedAt: '2026-11-06T01:00:00.000Z',
  packageItems: [{ platform: 'douyin', variantId: 'variant-douyin', title: 'v1', body: 'body', reviewStatus: 'approved' }]
} as PublishPackageRecord;

const currentPackage = {
  ...oldPackage,
  id: 'package-current',
  status: 'ready',
  createdAt: '2026-11-07T01:00:00.000Z',
  updatedAt: '2026-11-07T01:00:00.000Z',
  packageItems: [
    { platform: 'douyin', variantId: 'variant-douyin', title: 'v2', body: 'body', reviewStatus: 'approved' },
    { platform: 'xiaohongshu', variantId: 'variant-red', title: 'v1', body: 'body', reviewStatus: 'approved' }
  ]
} as PublishPackageRecord;

const jobs = [
  { id: 'old-job', publishPackageId: oldPackage.id, platform: 'douyin', status: 'published', releaseUrl: 'https://example.com/old', createdAt: '2026-11-06T02:00:00.000Z', updatedAt: '2026-11-06T02:00:00.000Z' },
  { id: 'new-job', publishPackageId: currentPackage.id, platform: 'douyin', status: 'publishing', releaseUrl: null, createdAt: '2026-11-07T02:00:00.000Z', updatedAt: '2026-11-07T02:00:00.000Z' }
] as PublishJobRecord[];

const [work] = buildPublishingWorks([project], [oldPackage, currentPackage], jobs);
assert.equal(work.id, project.id);
assert.equal(work.packages.length, 2);
assert.equal(work.currentPackage?.id, currentPackage.id);
assert.equal(work.channels.find((channel) => channel.platform === 'douyin')?.status, 'publishing');
assert.equal(work.channels.find((channel) => channel.platform === 'douyin')?.history.length, 2);
assert.equal(work.channels.find((channel) => channel.platform === 'xiaohongshu')?.status, 'ready');
assert.equal(work.isPublished, false);
assert.equal(publishingWorkspaceStage(work), 'publishing');

const sameTitleDifferentId = {
  ...project,
  id: 'work-2',
  workspaceId: 'workspace-1',
  title: project.title,
  updatedAt: '2026-11-07T03:00:00.000Z'
} as ContentProjectRecord;
const distinctWorks = buildPublishingWorks([project, sameTitleDifferentId], [oldPackage, currentPackage], jobs);
assert.deepEqual(new Set(distinctWorks.map((entry) => entry.id)), new Set(['work-1', 'work-2']));

const emptyLegacyProject = {
  ...project,
  id: 'work-without-release-channel',
  variants: [],
  topic: { ...project.topic, targetPlatforms: [] }
} as ContentProjectRecord;
assert.deepEqual(buildPublishingWorks([emptyLegacyProject], [], []), []);

const republishedJobs = [
  jobs[0],
  { ...jobs[1], id: 'republished-job', status: 'published', releaseUrl: 'https://example.com/new', publishedAt: '2026-11-07T03:00:00.000Z', updatedAt: '2026-11-07T03:00:00.000Z' },
  { id: 'red-job', publishPackageId: currentPackage.id, platform: 'xiaohongshu', status: 'publishing', releaseUrl: null, createdAt: '2026-11-07T02:30:00.000Z', updatedAt: '2026-11-07T02:30:00.000Z' }
] as PublishJobRecord[];
const [republishedWork] = buildPublishingWorks([project], [oldPackage, currentPackage], republishedJobs);
const douyin = republishedWork.channels.find((channel) => channel.platform === 'douyin');
assert.equal(douyin?.status, 'published');
assert.equal(douyin?.currentJob?.releaseUrl, 'https://example.com/new');
assert.deepEqual(douyin?.history.map((job) => job.releaseUrl), ['https://example.com/new', 'https://example.com/old']);
assert.equal(republishedWork.channels.find((channel) => channel.platform === 'xiaohongshu')?.status, 'publishing');
assert.equal(republishedWork.isPublished, false);
assert.equal(publishingWorkspaceStage(republishedWork), 'publishing');

const [preparingWork] = buildPublishingWorks([project], [currentPackage], []);
assert.equal(publishingWorkspaceStage(preparingWork), 'preparing');
const [heldWork] = buildPublishingWorks([project], [{ ...currentPackage, status: 'draft' }], [
  { ...jobs[1], provider: 'project_release_hold', status: 'scheduled' }
]);
assert.equal(heldWork.channels.find(channel => channel.platform === 'douyin')?.status, 'draft');
assert.equal(publishingWorkspaceStage(heldWork), 'preparing');

const [suggestedOnlyWork] = buildPublishingWorks([project], [], []);
assert.deepEqual(suggestedOnlyWork.channels, []);
assert.deepEqual(suggestedOnlyWork.suggestedPlatforms, ['douyin', 'xiaohongshu']);
assert.equal(publishingWorkspaceStage(suggestedOnlyWork), 'preparing');

const projectWithPreparedVersion = {
  ...project,
  variants: [{ platform: 'douyin', currentVersionId: 'version-douyin-1' }]
} as ContentProjectRecord;
const [preparedVersionWork] = buildPublishingWorks([projectWithPreparedVersion], [], []);
assert.deepEqual(preparedVersionWork.channels.map((channel) => channel.platform), ['douyin']);
assert.equal(preparedVersionWork.channels[0]?.status, 'draft');

const fullyPublishedJobs = currentPackage.packageItems.map((item, index) => ({
  id: `published-${index}`,
  publishPackageId: currentPackage.id,
  platform: item.platform,
  status: 'published',
  releaseUrl: `https://example.com/${item.platform}`,
  createdAt: `2026-11-07T0${index + 2}:00:00.000Z`,
  updatedAt: `2026-11-07T0${index + 2}:00:00.000Z`
})) as PublishJobRecord[];
const [publishedWork] = buildPublishingWorks([project], [currentPackage], fullyPublishedJobs);
assert.equal(publishingWorkspaceStage(publishedWork), 'published');

const xiaohongshuRepostPackage = {
  ...currentPackage,
  id: 'package-red-repost',
  createdAt: '2026-11-08T01:00:00.000Z',
  updatedAt: '2026-11-08T01:00:00.000Z',
  packageItems: [{ platform: 'xiaohongshu', variantId: 'variant-red', variantVersionId: 'version-red-2', title: 'v2', body: 'body', reviewStatus: 'approved' }]
} as PublishPackageRecord;
const independentChannelJobs = [
  fullyPublishedJobs[0],
  {
    id: 'red-repost-job',
    publishPackageId: xiaohongshuRepostPackage.id,
    platform: 'xiaohongshu',
    status: 'publishing',
    releaseUrl: null,
    createdAt: '2026-11-08T02:00:00.000Z',
    updatedAt: '2026-11-08T02:00:00.000Z'
  }
] as PublishJobRecord[];
const [independentChannelsWork] = buildPublishingWorks(
  [project],
  [currentPackage, xiaohongshuRepostPackage],
  independentChannelJobs
);
const independentDouyin = independentChannelsWork.channels.find((channel) => channel.platform === 'douyin');
const independentXiaohongshu = independentChannelsWork.channels.find((channel) => channel.platform === 'xiaohongshu');
assert.equal(independentDouyin?.status, 'published');
assert.equal(independentDouyin?.currentPackage?.id, currentPackage.id);
assert.equal(independentXiaohongshu?.status, 'publishing');
assert.equal(independentXiaohongshu?.currentPackage?.id, xiaohongshuRepostPackage.id);
assert.equal(publishingWorkspaceStage(independentChannelsWork), 'publishing');

// Cancelled secondary channels should not block a work from becoming 'published'
const cancelledOtherChannelJobs = [
  fullyPublishedJobs[0],
  {
    id: 'red-cancelled-job',
    publishPackageId: currentPackage.id,
    platform: 'xiaohongshu',
    status: 'cancelled',
    releaseUrl: null,
    createdAt: '2026-11-07T03:00:00.000Z',
    updatedAt: '2026-11-07T03:00:00.000Z'
  }
] as PublishJobRecord[];
const [publishedAfterCancelWork] = buildPublishingWorks([project], [currentPackage], cancelledOtherChannelJobs);
assert.equal(publishedAfterCancelWork.isPublished, true);
assert.equal(publishingWorkspaceStage(publishedAfterCancelWork), 'published');

console.log('publishing workspace aggregation tests passed');
