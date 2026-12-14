import type {
  ContentProjectRecord,
  PublishJobRecord,
  PublishPackageRecord
} from '../../lib/api/client';

export type PublishingChannelStatus = 'draft' | 'ready' | 'publishing' | 'published' | 'failed';
export type PublishingWorkspaceStage = 'preparing' | 'publishing' | 'published';

export type PublishingWorkChannel = {
  platform: string;
  status: PublishingChannelStatus;
  currentPackage: PublishPackageRecord | null;
  packageItem: PublishPackageRecord['packageItems'][number] | null;
  currentJob: PublishJobRecord | null;
  history: PublishJobRecord[];
};

export type PublishingWork = {
  id: string;
  project: ContentProjectRecord;
  projectLabel: string;
  packages: PublishPackageRecord[];
  currentPackage: PublishPackageRecord | null;
  channels: PublishingWorkChannel[];
  suggestedPlatforms: string[];
  isPublished: boolean;
  updatedAt: string;
};

export function activePublishingChannels(work: Pick<PublishingWork, 'channels'>): PublishingWorkChannel[] {
  return work.channels.filter((channel) => channel.currentJob?.status !== 'cancelled');
}

export function publishingWorkspaceStage(work: PublishingWork): PublishingWorkspaceStage {
  if (work.isPublished) return 'published';
  if (activePublishingChannels(work).some((channel) => channel.status === 'publishing')) return 'publishing';
  return 'preparing';
}

export function buildPublishingWorks(
  projects: ContentProjectRecord[],
  packages: PublishPackageRecord[],
  jobs: PublishJobRecord[]
): PublishingWork[] {
  return projects
    .filter((project) => project.status !== 'archived')
    .map((project) => {
      const workPackages = packages
        .filter((entry) => entry.projectId === project.id)
        .sort(newestFirst);
      const currentPackage = workPackages.find((entry) => entry.status !== 'archived') ?? null;
      const packageIds = new Set(workPackages.map((entry) => entry.id));
      const workJobs = jobs.filter((job) => packageIds.has(job.publishPackageId)).sort(newestFirst);
      const suggestedPlatforms = unique([
        ...project.variants.map((variant) => variant.platform),
        ...project.topic.targetPlatforms
      ]);
      const configuredPlatforms = unique([
        ...project.variants.filter((variant) => Boolean(variant.currentVersionId)).map((variant) => variant.platform),
        ...workPackages.flatMap((entry) => entry.packageItems.map((item) => item.platform)),
        ...workJobs.map(jobPlatform)
      ]);
      const channels = configuredPlatforms.map((platform) => buildPublishingChannel(platform, workPackages, workJobs));
      const activeChannels = channels.filter((channel) => channel.currentJob?.status !== 'cancelled');

      return {
        id: project.id,
        project,
        projectLabel: project.series?.name ?? project.topic.title,
        packages: workPackages,
        currentPackage,
        channels,
        suggestedPlatforms,
        isPublished: activeChannels.length > 0 && activeChannels.every((channel) => channel.status === 'published'),
        updatedAt: newestDate(project.updatedAt, currentPackage?.updatedAt, workJobs[0]?.updatedAt)
      };
    })
    .filter((work) => work.channels.length > 0 || work.suggestedPlatforms.length > 0)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function createPublishingDraftChannel(platform: string): PublishingWorkChannel {
  return {
    platform,
    status: 'draft',
    currentPackage: null,
    packageItem: null,
    currentJob: null,
    history: []
  };
}

function buildPublishingChannel(
  platform: string,
  workPackages: PublishPackageRecord[],
  workJobs: PublishJobRecord[]
): PublishingWorkChannel {
  const channelPackages = workPackages.filter((entry) => entry.packageItems.some((item) => item.platform === platform));
  const currentPackage = channelPackages.find((entry) => entry.status !== 'archived') ?? channelPackages[0] ?? null;
  const currentJobs = currentPackage
    ? workJobs.filter((job) => job.publishPackageId === currentPackage.id && jobPlatform(job) === platform)
    : [];
  const history = workJobs.filter((job) => jobPlatform(job) === platform && job.provider !== 'project_release_hold');
  const currentJob = currentJobs.find((job) => job.status !== 'cancelled') ?? currentJobs[0] ?? null;
  const packageItem = currentPackage?.packageItems.find((item) => item.platform === platform) ?? null;

  return {
    platform,
    status: channelStatus(currentJob, currentPackage, packageItem),
    currentPackage,
    packageItem,
    currentJob,
    history
  };
}

function channelStatus(
  job: PublishJobRecord | null,
  currentPackage: PublishPackageRecord | null,
  item: PublishPackageRecord['packageItems'][number] | null
): PublishingChannelStatus {
  if (job?.provider === 'project_release_hold') return 'draft';
  if (job?.status === 'published' && job.releaseUrl) return 'published';
  if (job?.status === 'publishing') return 'publishing';
  if (job?.status === 'failed') return 'failed';
  if (job?.status === 'scheduled') return 'ready';
  if (currentPackage?.status === 'ready' && item) return 'ready';
  return 'draft';
}

function jobPlatform(job: PublishJobRecord) {
  return job.platform ?? job.channel?.platform ?? '';
}

function newestFirst(left: { createdAt: string }, right: { createdAt: string }) {
  return right.createdAt.localeCompare(left.createdAt);
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function newestDate(...values: Array<string | null | undefined>) {
  return values.filter((value): value is string => Boolean(value)).sort().at(-1) ?? '';
}
