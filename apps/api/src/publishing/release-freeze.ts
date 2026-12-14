import type { Prisma } from '@maxsocial/db';

/** Held jobs only reserve a slot for a prepared release; they never reach a platform. */
export const RELEASE_HOLD_PROVIDER = 'project_release_hold';

export type FreezablePackage = {
  status: string;
  jobs: Array<{ status: string; provider: string }>;
};

/**
 * A package is frozen once it is confirmed (ready) or any real (non-held, non-cancelled) job exists.
 * Frozen packages are immutable publishing evidence: copy edits must go into a new package instead.
 */
export function isPackageFrozen(pkg: FreezablePackage) {
  if (pkg.status === 'ready' || pkg.status === 'archived') return true;
  return pkg.jobs.some((job) => job.provider !== RELEASE_HOLD_PROVIDER && job.status !== 'cancelled');
}

/**
 * A work is past creation once it is finalized (定稿) or any non-archived publish package exists for it.
 * From then on, copy-level operations belong to publishing and must not regress the creative lifecycle.
 */
export async function projectHasActiveRelease(tx: Prisma.TransactionClient, workspaceId: string, projectId: string) {
  const project = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId }, select: { finalizedAt: true, revisionRequestedAt: true } });
  // An open revision request means the work is intentionally back in creation.
  if (project?.revisionRequestedAt) return false;
  if (project?.finalizedAt) return true;
  const count = await tx.publishPackage.count({ where: { workspaceId, projectId, status: { not: 'archived' } } });
  return count > 0;
}

/**
 * Once a work is in release, copy-level operations (adding a platform, editing or reviewing platform copy)
 * must not move the creative lifecycle backwards. Only forward moves to `approved` are kept.
 */
export function releaseSafeProjectStatus<S extends string>(inRelease: boolean, next: S): S | undefined {
  if (!inRelease) return next;
  return next === 'approved' ? next : undefined;
}
