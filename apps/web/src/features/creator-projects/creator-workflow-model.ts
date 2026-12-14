import type { ContentWorkspace, ProjectWorkspaceV1 } from '@maxsocial/shared';

const producedPhases = new Set<ContentWorkspace['phase']>([
  'reviewing',
  'release_preparation',
  'publishing',
  'published',
]);

const outputRoles = new Set(['preview', 'final', 'final_video', 'publish_copy', 'cover']);

export type CreatorWorkflowSnapshot = {
  content: ContentWorkspace;
  briefConfirmed: boolean;
  productionPlanned: boolean;
  productionStarted: boolean;
  productionCompleted: boolean;
  reviewApproved: boolean;
  channelCount: number;
  publishedChannelCount: number;
  publishingChannelCount: number;
  failedChannelCount: number;
  releaseCompleted: boolean;
};

export function selectWorkspaceContent(workspace: ProjectWorkspaceV1 | null, contentId: string | null | undefined) {
  if (!workspace) return null;
  return workspace.contents.find((content) => content.id === contentId) ?? workspace.contents[0] ?? null;
}

export function deriveCreatorWorkflow(content: ContentWorkspace): CreatorWorkflowSnapshot {
  const channelCount = content.channelPosts.length;
  const publishedChannelCount = content.channelPosts.filter((post) => post.state === 'published' && post.publication).length;
  return {
    content,
    briefConfirmed: content.confirmedRevision?.id === content.headRevision.id,
    productionPlanned: Boolean(content.productionSelection || content.brief.creationPreset),
    productionStarted: Boolean(content.execution.activeTaskId || content.execution.tasks.length || content.files.length),
    productionCompleted: producedPhases.has(content.phase) || content.files.some((file) => outputRoles.has(file.role)),
    reviewApproved: content.approval.overall === 'approved' || ['release_preparation', 'publishing', 'published'].includes(content.phase),
    channelCount,
    publishedChannelCount,
    publishingChannelCount: content.channelPosts.filter((post) => post.state === 'publishing').length,
    failedChannelCount: content.channelPosts.filter((post) => post.state === 'failed').length,
    releaseCompleted: channelCount > 0 && publishedChannelCount === channelCount,
  };
}
