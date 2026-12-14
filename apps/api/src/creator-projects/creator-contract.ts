import { createHash } from 'node:crypto';
import { Prisma } from '@maxsocial/db';
import type { CreatorIntake } from '@maxsocial/shared';

export function canonicalDigest(value: unknown): string {
  const canonical = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, x]) => [k, canonical(x)]));
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('Non-finite contract number.');
    if (v === undefined) throw new Error('Undefined contract value.');
    return v;
  };
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}
export const creatorContractVersion = 'ms20-domain.v1';

export function writeProjectRevision(tx: Prisma.TransactionClient, userId: string, projectId: string, workspaceId: string,
  ordinal: number, parentRevisionId: string | null, brief: CreatorIntake['briefDraft'], sourceIds: string[],
  sourceDigests: string[], reason: string, skillSelection: Prisma.InputJsonValue | null = null) {
  const content = { brief, sourceIds: [...sourceIds].sort(), skillSelection };
  return tx.projectRevision.create({ data: {
    projectId, workspaceId, ordinal, parentRevisionId, brief: JSON.parse(JSON.stringify(brief)),
    skillSelection: skillSelection ?? Prisma.JsonNull, sourceIds: content.sourceIds, contentDigest: canonicalDigest(content),
    productionDigest: canonicalDigest({ brief, sources: [...sourceDigests].sort(), skillSelection }),
    decisions: [{ actorUserId: userId, reason }], createdById: userId
  } });
}
