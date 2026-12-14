import { z } from 'zod';
import { skillPackageSourceSchema } from './skill-packages.js';

export const referenceExtractionCapability = 'reference_video_extraction_v1';
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const referenceArtifactSchema=z.object({id:z.string().min(1),
  role:z.string().regex(/^(?:breakdown|storyboard|proposal|review|bundle|qa|(?:sample|comparison|variation):[a-z][a-z0-9-]{0,60})$/),
  sha256:hash,media:z.object({width:z.number().int().positive(),height:z.number().int().positive(),duration:z.number().positive().max(15),fps:z.number().positive().optional()}).strict().optional()
}).strict().superRefine((value,ctx)=>{if(/^(sample|comparison|variation):/.test(value.role)&&!value.media)ctx.addIssue({code:'custom',message:'Sample media dimensions and duration required.'});});
export const referenceMediaPinSchema = z.object({
  versionId: z.string().min(1), sha256: hash, byteSize: z.number().int().positive().max(32 * 1024 * 1024),
  contentType: z.literal('video/mp4'), filename: z.string().min(1).max(240)
}).strict();
export const extractionItemSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,60}$/), kind: z.enum(['style', 'template', 'motion']),
  name: z.string().min(1).max(100), purpose: z.string().min(1).max(800),
  source: z.object({start: z.number().nonnegative(), end: z.number().positive(), evidence: z.string().min(1).max(1800)}).strict(),
  mechanism: z.string().min(1).max(3000), appearance: z.string().min(1).max(1800),
  inputs: z.array(z.object({name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,60}$/),
    type: z.enum(['text', 'number', 'list', 'image']), description: z.string().min(1).max(400)}).strict()).min(1).max(12),
  timing: z.object({trigger: z.string().min(1).max(500), enter: z.number().min(0).max(5),
    hold: z.number().min(.25).max(15), exit: z.number().min(0).max(5)}).strict(),
  sampleSeconds: z.number().min(2).max(15), limitations: z.array(z.string().max(800)).max(12)
}).strict().refine(item => item.source.end > item.source.start && item.source.end - item.source.start <= 30,
  {message: 'A source segment must be ordered and at most 30 seconds.'});
export const extractionProposalSchema = z.object({
  summary: z.string().min(1).max(2000), duration: z.number().positive().max(600),
  coverage: z.object({visualReview: z.boolean(), ocr: z.boolean(), asr: z.boolean(), audioSeparation: z.boolean(),
    limitations: z.array(z.string().max(1000)).max(20)}).strict(),
  items: z.array(extractionItemSchema).max(9), uncertainties: z.array(z.string().max(1200)).max(20)
}).strict().superRefine((plan, ctx) => {
  if (new Set(plan.items.map(i => i.id)).size !== plan.items.length) ctx.addIssue({code: 'custom', message: 'Duplicate asset IDs.'});
  plan.items.forEach((item, index) => {if (item.source.end > plan.duration + .05) ctx.addIssue({code: 'custom', path: ['items', index, 'source'], message: 'Segment exceeds source duration.'});});
});
export const extractionApprovalSchema = z.object({proposalDigest: hash, selectedIds: z.array(z.string()).min(1).max(9),
  confirmation: z.literal('GENERATE_REFERENCE_ASSETS')}).strict();
export const extractionTaskSchema = z.object({
  id: z.string().min(1), generation: z.number().int().nonnegative(), action: z.enum(['analyze', 'refine', 'produce']),
  source: referenceMediaPinSchema, skill: z.object({versionId: z.string(), source: skillPackageSourceSchema, entrySha256: hash}).strict(),
  instructions: z.string().max(4000).default(''), proposal: extractionProposalSchema.optional(), proposalDigest: hash.optional(),
  selectedIds: z.array(z.string()).max(9).optional(), renderer: skillPackageSourceSchema.optional()
}).strict().superRefine((task, ctx) => {
  if (task.action !== 'analyze' && !task.proposal) ctx.addIssue({code: 'custom', message: 'Existing proposal required.'});
  if (task.action === 'produce' && (!task.proposalDigest || !task.selectedIds?.length || !task.renderer)) ctx.addIssue({code: 'custom', message: 'Approved plan and renderer pins required.'});
});
export const extractionQaSchema = z.object({passed: z.boolean(), summary: z.string().min(1).max(2000),
  checks: z.array(z.object({assetId: z.string(), passed: z.boolean(), evidence: z.string().min(1).max(1600),
    findings: z.array(z.string().max(1200)).max(12)}).strict()).min(1).max(9)}).strict();
export type ExtractionProposal = z.infer<typeof extractionProposalSchema>;
export type ExtractionItem = z.infer<typeof extractionItemSchema>;
export type ExtractionTask = z.infer<typeof extractionTaskSchema>;
export type ExtractionQa = z.infer<typeof extractionQaSchema>;
export const reusableVisualSelectionSchema = z.array(z.object({versionId: z.string().min(1), reason: z.string().min(1).max(800)}).strict()).max(9);
export const reusableVisualPinSchema = z.object({
  versionId:z.string().regex(/^[a-z0-9_-]{1,100}$/i), digest:hash, kind:z.enum(['style','template','motion']), name:z.string().min(1), reason:z.string(),
  configuration:z.object({item:extractionItemSchema,engine:z.literal('remotion'),entry:z.literal('src/ReusableScene.tsx'),
    export:z.literal('ReusableScene'),props:z.object({assetId:z.string()}),compatibility:z.array(z.literal('shotcraft')),
    source:z.object({versionId:z.string(),sha256:hash,segment:z.object({start:z.number(),end:z.number(),evidence:z.string()})}),
    extractionSkillVersionId:z.string(),proposalDigest:hash}).strict(),
  bundle:z.object({fileId:z.string(),versionId:z.string(),referenceId:z.string(),sha256:hash,byteSize:z.number().int().positive().max(32*1024*1024)}).strict()
}).strict();
export type ReusableVisualPin=z.infer<typeof reusableVisualPinSchema>;
export const reusableVisualPinsSchema=z.array(reusableVisualPinSchema).max(9);
