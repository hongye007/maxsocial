import { z } from 'zod';

export const factClaimSchema = z.object({
  id: z.string().trim().min(1).max(64),
  claim: z.string().trim().min(1).max(320),
  where: z.enum(['on-screen', 'narration', 'caption']),
  provenance: z.enum(['verified', 'user_provided', 'generated']),
  sourceUrl: z.string().trim().url().max(1024).optional(),
  evidenceNote: z.string().trim().min(1).max(240).optional(),
  shotId: z.string().trim().min(1).max(64).optional()
}).strict();

export type FactClaim = z.infer<typeof factClaimSchema>;

export const unresolvedFactSchema = z.object({
  topic: z.string().trim().min(1).max(200),
  reason: z.string().trim().min(1).max(320),
  conflictingSources: z.array(z.string().trim().url().max(1024)).max(8).optional()
}).strict();

export type UnresolvedFact = z.infer<typeof unresolvedFactSchema>;

export const factLedgerSchema = z.object({
  version: z.literal(1),
  projectId: z.string().trim().min(1).max(120).optional(),
  about: z.string().trim().min(1).max(400),
  claims: z.array(factClaimSchema).max(200),
  /** Explicit conflicting or missing facts surfaced during research (adapted from Deep Research Apache-2.0) instead of guessing. */
  unresolved: z.array(unresolvedFactSchema).max(50).optional()
}).strict();

export type FactLedger = z.infer<typeof factLedgerSchema>;

export interface FactLedgerAudit {
  ok: boolean;
  totalClaims: number;
  verifiedCount: number;
  userProvidedCount: number;
  generatedCount: number;
  unresolvedCount: number;
  ungroundedIds: string[];
  summary: string;
}

/**
 * Audits a FactLedger before delivery: every `verified` claim must carry either a sourceUrl
 * or an explicit evidenceNote, preventing hallucinated on-screen claims from slipping into finals.
 */
export function auditFactLedger(ledger: FactLedger, language: 'zh' | 'en' = 'zh'): FactLedgerAudit {
  const ungroundedIds: string[] = [];
  let verifiedCount = 0;
  let userProvidedCount = 0;
  let generatedCount = 0;

  for (const item of ledger.claims) {
    if (item.provenance === 'verified') {
      verifiedCount += 1;
      if (!item.sourceUrl && !item.evidenceNote) {
        ungroundedIds.push(item.id);
      }
    } else if (item.provenance === 'user_provided') {
      userProvidedCount += 1;
    } else {
      generatedCount += 1;
    }
  }

  const unresolvedCount = ledger.unresolved?.length ?? 0;
  const ok = ungroundedIds.length === 0;
  const unresolvedSuffixZh = unresolvedCount ? `，另有 ${unresolvedCount} 项待确认/冲突点已显式标注` : '';
  const unresolvedSuffixEn = unresolvedCount ? ` (${unresolvedCount} unresolved/conflicting items flagged)` : '';
  const summary = language === 'zh'
    ? (ok
      ? `事实台账通过：共 ${ledger.claims.length} 条主张（已核验 ${verifiedCount}、用户提供 ${userProvidedCount}、生成文案 ${generatedCount}${unresolvedSuffixZh}）。`
      : `事实台账未通过：${ungroundedIds.length} 条标为已核验的主张缺少来源链接或证据说明${unresolvedSuffixZh}。`)
    : (ok
      ? `Fact ledger passed: ${ledger.claims.length} claims (${verifiedCount} verified, ${userProvidedCount} user-provided, ${generatedCount} generated)${unresolvedSuffixEn}.`
      : `Fact ledger failed: ${ungroundedIds.length} verified claims are missing sourceUrl or evidenceNote${unresolvedSuffixEn}.`);

  return {
    ok,
    totalClaims: ledger.claims.length,
    verifiedCount,
    userProvidedCount,
    generatedCount,
    unresolvedCount,
    ungroundedIds,
    summary
  };
}
