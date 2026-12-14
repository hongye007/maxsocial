import type { Prisma } from '@maxsocial/db';
import { canonicalDigest } from './creator-contract.js';

export type CurrentRevision = { id: string; brief: Prisma.JsonValue; sourceIds: Prisma.JsonValue; skillSelection: Prisma.JsonValue | null };

export function compareBriefRevisions(previous: CurrentRevision, current: CurrentRevision) {
  const previousBrief = previous.brief as Record<string, Prisma.JsonValue>;
  const brief = current.brief as Record<string, Prisma.JsonValue>;
  const changedFields = [...new Set([...Object.keys(previousBrief), ...Object.keys(brief)])].sort()
    .filter(field => canonicalDigest(previousBrief[field] ?? null) !== canonicalDigest(brief[field] ?? null));
  const sourcesChanged = canonicalDigest([...(previous.sourceIds as string[])].sort()) !== canonicalDigest([...(current.sourceIds as string[])].sort());
  const recipeChanged = canonicalDigest(previous.skillSelection) !== canonicalDigest(current.skillSelection);
  return {
    previousRevisionId: previous.id,
    currentRevisionId: current.id,
    changedFields,
    changes: changedFields.map(field => ({ field, before: previousBrief[field] ?? null, after: brief[field] ?? null })),
    sourcesChanged,
    recipeChanged,
    reviewNarration: changedFields.some(field => !['platforms', 'openQuestions'].includes(field)),
    reviewMaterials: sourcesChanged || recipeChanged || changedFields.some(field => ['topic','objective','audience','angle','outline','resourceNeeds','constraints'].includes(field))
  };
}
