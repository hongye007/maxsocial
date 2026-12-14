import { z } from 'zod';

export const retrospectiveTriggerSchema = z.enum([
  'task_completed',
  'task_failed',
  'review_changes_requested',
  'manual'
]);
export type RetrospectiveTrigger = z.infer<typeof retrospectiveTriggerSchema>;

export const retrospectiveVerdictSchema = z.enum(['optimal', 'improvable', 'blocked']);
export type RetrospectiveVerdict = z.infer<typeof retrospectiveVerdictSchema>;

export const retrospectiveDimensionStatusSchema = z.enum(['good', 'needs_attention', 'failed', 'not_applicable']);
export type RetrospectiveDimensionStatus = z.infer<typeof retrospectiveDimensionStatusSchema>;

export const retrospectiveDimensionSchema = z.object({
  status: retrospectiveDimensionStatusSchema,
  score: z.number().int().min(0).max(100),
  summary: z.string().trim().min(1).max(300),
  findings: z.array(z.string().trim().min(1).max(260)).max(6)
});
export type RetrospectiveDimension = z.infer<typeof retrospectiveDimensionSchema>;

export const retrospectiveDimensionsSchema = z.object({
  script: retrospectiveDimensionSchema,
  video: retrospectiveDimensionSchema,
  process: retrospectiveDimensionSchema
});
export type RetrospectiveDimensions = z.infer<typeof retrospectiveDimensionsSchema>;

export const evolutionRuleCategorySchema = z.enum(['script', 'visual', 'process', 'template_default']);
export type EvolutionRuleCategory = z.infer<typeof evolutionRuleCategorySchema>;

export const evolutionRuleStatusSchema = z.enum(['active', 'paused', 'reverted']);
export type EvolutionRuleStatus = z.infer<typeof evolutionRuleStatusSchema>;

export const retrospectiveProposalDecisionSchema = z.enum(['pending', 'adopted', 'dismissed']);
export type RetrospectiveProposalDecision = z.infer<typeof retrospectiveProposalDecisionSchema>;

export const retrospectiveProposalSchema = z.object({
  id: z.string().trim().min(1).max(80),
  category: evolutionRuleCategorySchema,
  scope: z.string().trim().min(1).max(80).default('all'),
  title: z.string().trim().min(1).max(120),
  rationale: z.string().trim().min(1).max(400),
  action: z.string().trim().min(1).max(400),
  ruleInstruction: z.string().trim().min(1).max(500),
  decision: retrospectiveProposalDecisionSchema.default('pending'),
  adoptedRuleId: z.string().trim().min(1).max(80).nullable().optional()
});
export type RetrospectiveProposal = z.infer<typeof retrospectiveProposalSchema>;

export const retrospectiveEvidenceSnapshotSchema = z.object({
  taskId: z.string().nullable().optional(),
  taskKind: z.string().nullable().optional(),
  taskStatus: z.string().nullable().optional(),
  failureCode: z.string().nullable().optional(),
  failureReason: z.string().nullable().optional(),
  durationSec: z.number().nullable().optional(),
  scriptCharCount: z.number().int().nullable().optional(),
  scriptLineCount: z.number().int().nullable().optional(),
  maxLineChars: z.number().int().nullable().optional(),
  videoDurationSec: z.number().nullable().optional(),
  videoWidth: z.number().int().nullable().optional(),
  videoHeight: z.number().int().nullable().optional(),
  qaIssueCount: z.number().int().nullable().optional(),
  eventCount: z.number().int().nullable().optional(),
  reviewReason: z.string().nullable().optional(),
  templateSlug: z.string().nullable().optional()
});
export type RetrospectiveEvidenceSnapshot = z.infer<typeof retrospectiveEvidenceSnapshotSchema>;

export const projectRetrospectiveSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  projectId: z.string(),
  taskId: z.string().nullable(),
  trigger: retrospectiveTriggerSchema,
  status: z.enum(['completed', 'failed']),
  verdict: retrospectiveVerdictSchema,
  summary: z.string(),
  dimensions: retrospectiveDimensionsSchema,
  proposals: z.array(retrospectiveProposalSchema),
  evidenceSnapshot: retrospectiveEvidenceSnapshotSchema,
  analyzerMode: z.enum(['rules_only', 'rules_plus_llm']),
  createdAt: z.string()
});
export type ProjectRetrospectiveRecord = z.infer<typeof projectRetrospectiveSchema>;

export const workspaceEvolutionRuleSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  sourceRetrospectiveId: z.string().nullable(),
  sourceProposalId: z.string().nullable(),
  category: evolutionRuleCategorySchema,
  scope: z.string(),
  title: z.string(),
  instruction: z.string(),
  status: evolutionRuleStatusSchema,
  appliedCount: z.number().int(),
  adoptedByUserId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
});
export type WorkspaceEvolutionRuleRecord = z.infer<typeof workspaceEvolutionRuleSchema>;

export const updateEvolutionRuleInputSchema = z.object({
  status: evolutionRuleStatusSchema.optional(),
  title: z.string().trim().min(1).max(120).optional(),
  instruction: z.string().trim().min(1).max(500).optional(),
  scope: z.string().trim().min(1).max(80).optional()
});
export type UpdateEvolutionRuleInput = z.infer<typeof updateEvolutionRuleInputSchema>;

export const activeEvolutionRulePromptItemSchema = z.object({
  id: z.string(),
  category: evolutionRuleCategorySchema,
  scope: z.string(),
  title: z.string(),
  instruction: z.string()
});
export type ActiveEvolutionRulePromptItem = z.infer<typeof activeEvolutionRulePromptItemSchema>;
