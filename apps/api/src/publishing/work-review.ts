import type { Prisma } from '@maxsocial/db';
import { stableRequestDigest } from '../local-runtime/task-leases.js';

type Task = { id: string; kind: string; status: string; retryOfTaskId: string | null; rootTaskId: string | null };
type Variant = { id: string; platform: string; title: string; body: string; status: string; currentVersionId: string | null };
type Asset = { id: string; agentTaskId: string | null; role: string; reviewStatus: string; storageMode: string; metadata: Prisma.JsonValue | null };
export type ReviewProject = { id: string; status: string; topic: { targetPlatforms: string[] }; agentTasks: Task[]; variants: Variant[]; assets: Asset[] };

// Inputs are ordered newest first. A failed or pending new attempt never falls back to old media.
export function workReviewSnapshot<T extends Asset>(project: Omit<ReviewProject, 'assets'> & { assets: T[] }, selectedIds?: string[]) {
  const productions = project.agentTasks.filter((task) => ['render', 'voiceover', 'media_pipeline'].includes(task.kind));
  const current = productions.find((candidate) => !productions.some((other) => other.retryOfTaskId === candidate.id));
  const task = current ? { id: current.id, kind: current.kind, status: current.status, retryOfTaskId: current.retryOfTaskId, rootTaskId: current.rootTaskId } : null;
  const selectedVariants = selectedIds ? project.variants.filter((variant) => selectedIds.includes(variant.id)) : null;
  const requiredPlatforms = [...new Set(selectedVariants
    ? selectedVariants.map((variant) => variant.platform)
    : project.topic.targetPlatforms.length ? project.topic.targetPlatforms : project.variants.map((variant) => variant.platform))].sort();
  const latest = requiredPlatforms.flatMap((platform) => { const variant = project.variants.find((entry) => entry.platform === platform); return variant ? [variant] : []; });
  const variants = (selectedVariants ?? latest).sort((a, b) => a.platform.localeCompare(b.platform) || a.id.localeCompare(b.id));
  const assets = project.assets.filter((asset) => !task || asset.agentTaskId === task.id);
  const final = assets.find((asset) => asset.role === 'final_video' && ['managed_artifact', 'creator_upload'].includes(asset.storageMode)) ?? null;
  const blockers: Array<{ code: string; platform?: string; id?: string }> = [];
  if (project.status === 'archived') blockers.push({ code: 'archived' });
  if (task && task.status !== 'completed') blockers.push({ code: 'production_unfinished', id: task.id });
  for (const platform of requiredPlatforms) {
    const selected = variants.filter((variant) => variant.platform === platform);
    if (selected.length !== 1) blockers.push({ code: selected.length ? 'duplicate_copy' : 'missing_copy', platform });
  }
  if (!requiredPlatforms.length) blockers.push({ code: 'missing_copy' });
  for (const variant of variants) {
    if (!latest.some((item) => item.id === variant.id)) blockers.push({ code: 'superseded_copy', id: variant.id, platform: variant.platform });
    if (variant.status !== 'approved') blockers.push({ code: 'copy_unapproved', id: variant.id, platform: variant.platform });
  }
  if (requiredPlatforms.some((platform) => ['youtube', 'tiktok', 'douyin', 'bilibili'].includes(platform))) {
    if (!final) blockers.push({ code: 'missing_final' });
    else if (final.reviewStatus !== 'approved') blockers.push({ code: 'final_unapproved', id: final.id });
  }
  const snapshot = { projectId: project.id, archived: project.status === 'archived', requiredPlatforms, task,
    final: final ? { id: final.id, agentTaskId: final.agentTaskId, reviewStatus: final.reviewStatus, metadata: final.metadata } : null,
    variants: variants.map((variant) => ({ id: variant.id, platform: variant.platform, title: variant.title, body: variant.body, status: variant.status, currentVersionId: variant.currentVersionId })), blockers };
  return { ...snapshot, digest: stableRequestDigest(snapshot), ready: blockers.length === 0, eligibleAssets: task && task.status !== 'completed' ? [] : assets };
}

export function packageCopyMatches(item: { title: string; body: string; variantVersionId?: string | null }, variant: { title: string; body: string; currentVersionId: string | null }) {
  return item.title === variant.title && item.body === variant.body && (item.variantVersionId === undefined || item.variantVersionId === variant.currentVersionId);
}

export function packageSnapshotMatches(items: Array<{ variantId: string; variantVersionId?: string | null; platform: string; title: string; body: string; media: Array<{ assetId: string }> }>, snapshot: ReturnType<typeof workReviewSnapshot>) {
  return snapshot.ready && items.length === snapshot.requiredPlatforms.length && snapshot.requiredPlatforms.every((platform) => items.filter((item) => item.platform === platform).length === 1) && items.every((item) => {
    const variant = snapshot.variants.find((entry) => entry.id === item.variantId);
    return Boolean(variant && packageCopyMatches(item, variant)) && (!['youtube', 'tiktok', 'douyin', 'bilibili'].includes(item.platform) || (item.media.length === 1 && item.media[0].assetId === snapshot.final?.id));
  });
}
