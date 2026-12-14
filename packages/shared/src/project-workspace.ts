import { z } from 'zod';

export const projectWorkspaceV1SchemaVersion = 'maxsocial.project-workspace.v1' as const;

// Public IDs are intentionally opaque. Consumers may compare or transport them, never parse them.
export const opaqueIdSchema = z.string().min(1).max(200);
export type OpaqueId = string;

const isoDateTimeSchema = z.string().datetime();
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const relativeOrAbsoluteHrefSchema = z.string().min(1).max(2048);
const nullableOpaqueIdSchema = opaqueIdSchema.nullable();

export const projectCompatibilityModeSchema = z.enum([
  'native',
  'legacy_1to1',
  'derived',
  'ambiguous',
  'orphaned'
]);

export const projectCompatibilityInfoSchema = z.object({
  mode: projectCompatibilityModeSchema,
  sourceEntityType: z.string().min(1).max(120),
  sourceEntityIds: z.array(opaqueIdSchema).max(200),
  warnings: z.array(z.object({
    code: z.string().min(1).max(120),
    message: z.string().min(1).max(1000)
  }).strict()).max(100)
}).strict();

export const projectWorkspacePermissionsSchema = z.object({
  read: z.boolean(),
  edit: z.boolean(),
  execute: z.boolean(),
  approve: z.boolean(),
  publish: z.boolean(),
  archive: z.boolean()
}).strict();

export const projectSummarySchema = z.object({
  id: opaqueIdSchema,
  name: z.string().min(1).max(200),
  status: z.enum(['active', 'publishing', 'published', 'archived']),
  contentCount: z.number().int().min(0).max(500),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  permissions: projectWorkspacePermissionsSchema
}).strict();

export const contentRevisionViewSchema = z.object({
  id: opaqueIdSchema,
  ordinal: z.number().int().positive(),
  parentRevisionId: nullableOpaqueIdSchema,
  contentDigest: digestSchema,
  productionDigest: digestSchema,
  sourceIds: z.array(opaqueIdSchema).max(50),
  confirmedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema
}).strict();

export const contentBriefViewSchema = z.object({
  topic: z.string().max(200),
  objective: z.string().max(4000),
  audience: z.string().max(4000),
  coreArgument: z.string().max(4000),
  angle: z.string().max(4000),
  platforms: z.array(z.string().min(1).max(80)).max(50),
  language: z.string().min(1).max(40),
  creationPreset: z.string().min(1).max(120).nullable()
}).strict();

export const productionSelectionViewSchema = z.object({
  skill: z.object({
    id: opaqueIdSchema,
    versionId: opaqueIdSchema,
    version: z.string().min(1).max(120),
    manifestDigest: digestSchema
  }).strict(),
  template: z.object({
    id: opaqueIdSchema,
    versionId: opaqueIdSchema,
    version: z.string().min(1).max(120),
    digest: digestSchema
  }).strict(),
  recipe: z.object({
    id: z.string().min(1).max(160),
    version: z.string().min(1).max(120)
  }).strict().nullable()
}).strict();

export const sourceSnapshotViewSchema = z.object({
  id: opaqueIdSchema,
  title: z.string().max(500),
  url: z.string().url().max(2048).nullable(),
  capturedAt: isoDateTimeSchema,
  content: z.string().max(100_000),
  snapshotDigest: digestSchema
}).strict();

export const fileReferenceViewSchema = z.object({
  referenceId: opaqueIdSchema,
  role: z.string().min(1).max(160),
  ownerKind: z.string().min(1).max(80),
  ownerKey: z.string().min(1).max(300),
  file: z.object({
    id: opaqueIdSchema,
    name: z.string().min(1).max(500),
    kind: z.string().min(1).max(120),
    headVersionId: nullableOpaqueIdSchema
  }).strict(),
  version: z.object({
    id: opaqueIdSchema,
    ordinal: z.number().int().positive(),
    filename: z.string().min(1).max(500),
    contentType: z.string().min(1).max(255),
    byteSize: z.number().int().nonnegative(),
    sha256: digestSchema,
    productionDigest: digestSchema,
    taskId: nullableOpaqueIdSchema,
    runId: nullableOpaqueIdSchema,
    projectRevisionId: opaqueIdSchema
  }).strict(),
  isHead: z.boolean(),
  download: z.object({
    href: relativeOrAbsoluteHrefSchema,
    expiresAt: isoDateTimeSchema.nullable()
  }).strict().nullable()
}).strict();

export const executionTaskViewSchema = z.object({
  id: opaqueIdSchema,
  kind: z.string().min(1).max(160),
  status: z.string().min(1).max(80),
  projectRevisionId: nullableOpaqueIdSchema,
  inputDigest: digestSchema.nullable(),
  rootTaskId: nullableOpaqueIdSchema,
  retryOfTaskId: nullableOpaqueIdSchema,
  latestRun: z.object({
    id: opaqueIdSchema,
    status: z.string().min(1).max(80),
    startedAt: isoDateTimeSchema,
    completedAt: isoDateTimeSchema.nullable()
  }).strict().nullable(),
  latestEvents: z.array(z.object({
    id: opaqueIdSchema,
    level: z.string().min(1).max(80),
    message: z.string().max(4000),
    createdAt: isoDateTimeSchema
  }).strict()).max(10),
  artifacts: z.array(z.object({
    id: opaqueIdSchema,
    kind: z.string().min(1).max(160),
    filename: z.string().min(1).max(500),
    fileVersionId: nullableOpaqueIdSchema,
    runId: nullableOpaqueIdSchema
  }).strict()).max(100)
}).strict();

export const executionSummarySchema = z.object({
  activeTaskId: nullableOpaqueIdSchema,
  tasks: z.array(executionTaskViewSchema).max(20),
  historyHref: relativeOrAbsoluteHrefSchema
}).strict();

export const approvalSummarySchema = z.object({
  overall: z.enum(['not_ready', 'pending', 'approved', 'rejected', 'stale']),
  subjects: z.array(z.object({
    decisionId: opaqueIdSchema,
    subjectType: z.enum(['file_version', 'content_version']),
    subjectId: opaqueIdSchema,
    action: z.enum(['approve', 'reject', 'revoke']),
    contentDigest: digestSchema,
    dependencyDigest: digestSchema,
    purpose: z.string().min(1).max(160),
    actorUserId: opaqueIdSchema,
    createdAt: isoDateTimeSchema,
    current: z.boolean()
  }).strict()).max(200)
}).strict();

export const publishAttemptViewSchema = z.object({
  id: opaqueIdSchema,
  rootAttemptId: opaqueIdSchema,
  retryOfAttemptId: nullableOpaqueIdSchema,
  provider: z.string().min(1).max(160),
  status: z.enum(['scheduled', 'publishing', 'published', 'failed', 'cancelled']),
  progress: z.array(z.object({
    step: z.string().min(1).max(160),
    status: z.string().min(1).max(80),
    at: isoDateTimeSchema,
    detail: z.string().max(1000).optional()
  }).strict()).max(100),
  failure: z.object({
    code: z.string().min(1).max(120),
    message: z.string().min(1).max(2000)
  }).strict().nullable(),
  startedAt: isoDateTimeSchema.nullable(),
  completedAt: isoDateTimeSchema.nullable()
}).strict();

export const publicationViewSchema = z.object({
  id: opaqueIdSchema,
  sourceAttemptId: opaqueIdSchema,
  receiptSource: z.enum(['adapter', 'operator_reported']),
  releaseUrl: z.string().url().max(2048).refine((value) => value.startsWith('https://'), 'Publication URLs must use HTTPS.').nullable(),
  externalId: z.string().min(1).max(500).nullable(),
  publishedAt: isoDateTimeSchema,
  versionPins: z.object({
    contentRevisionId: opaqueIdSchema,
    contentVersionId: nullableOpaqueIdSchema,
    fileVersionIds: z.array(opaqueIdSchema).max(100),
    releaseSnapshotId: opaqueIdSchema
  }).strict(),
  metrics: z.object({
    latestSnapshotId: nullableOpaqueIdSchema,
    latestSnapshotAt: isoDateTimeSchema.nullable(),
    snapshotCount: z.number().int().nonnegative(),
    href: relativeOrAbsoluteHrefSchema
  }).strict()
}).strict().refine((value) => Boolean(value.releaseUrl || value.externalId), {
  message: 'A publication requires a release URL or external ID.',
  path: ['releaseUrl']
});

export const channelPostViewSchema = z.object({
  id: opaqueIdSchema,
  contentId: opaqueIdSchema,
  channel: z.object({
    id: nullableOpaqueIdSchema,
    platform: z.string().min(1).max(80),
    accountName: z.string().max(200).nullable(),
    accountHandle: z.string().max(200).nullable()
  }).strict(),
  contentType: z.string().min(1).max(120),
  state: z.enum(['draft', 'needs_input', 'validating', 'ready', 'publishing', 'published', 'failed', 'archived']),
  selected: z.object({
    contentRevisionId: opaqueIdSchema,
    contentVariantId: nullableOpaqueIdSchema,
    contentVersionId: nullableOpaqueIdSchema,
    fileVersionIds: z.array(opaqueIdSchema).max(100)
  }).strict(),
  validation: z.object({
    status: z.enum(['not_run', 'blocked', 'passed', 'stale']),
    issues: z.array(z.object({
      field: z.string().min(1).max(300),
      code: z.string().min(1).max(120),
      message: z.string().min(1).max(1000)
    }).strict()).max(100),
    validatedAt: isoDateTimeSchema.nullable()
  }).strict(),
  latestAttempt: publishAttemptViewSchema.nullable(),
  publication: publicationViewSchema.nullable(),
  attemptCount: z.number().int().nonnegative(),
  historyHref: relativeOrAbsoluteHrefSchema,
  compatibility: projectCompatibilityInfoSchema
}).strict();

export const projectWorkspaceBlockerSchema = z.object({
  code: z.string().min(1).max(120),
  message: z.string().min(1).max(1000),
  field: z.string().min(1).max(300).optional()
}).strict();

export const projectWorkspaceNextActionSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(300),
  href: relativeOrAbsoluteHrefSchema.optional(),
  command: z.string().min(1).max(160).optional(),
  enabled: z.boolean()
}).strict().refine((value) => Boolean(value.href || value.command), {
  message: 'A next action requires a link or command.'
});

export const contentWorkspaceSchema = z.object({
  id: opaqueIdSchema,
  projectId: opaqueIdSchema,
  name: z.string().min(1).max(200),
  contentType: z.enum(['video', 'image_post', 'article', 'audio', 'mixed', 'unknown']),
  language: z.string().min(1).max(40),
  phase: z.enum([
    'brief_pending',
    'planning',
    'producing',
    'reviewing',
    'release_preparation',
    'publishing',
    'published',
    'archived'
  ]),
  generation: z.number().int().nonnegative(),
  headRevision: contentRevisionViewSchema,
  confirmedRevision: contentRevisionViewSchema.nullable(),
  brief: contentBriefViewSchema,
  productionSelection: productionSelectionViewSchema.nullable(),
  sources: z.array(sourceSnapshotViewSchema).max(50),
  files: z.array(fileReferenceViewSchema).max(200),
  execution: executionSummarySchema,
  approval: approvalSummarySchema,
  channelPosts: z.array(channelPostViewSchema).max(100),
  blockers: z.array(projectWorkspaceBlockerSchema).max(100),
  nextActions: z.array(projectWorkspaceNextActionSchema).max(50),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema
}).strict();

export const projectWorkspaceLinksSchema = z.object({
  self: relativeOrAbsoluteHrefSchema,
  messages: relativeOrAbsoluteHrefSchema,
  taskHistory: relativeOrAbsoluteHrefSchema,
  fileHistory: relativeOrAbsoluteHrefSchema,
  publicationHistory: relativeOrAbsoluteHrefSchema,
  metrics: relativeOrAbsoluteHrefSchema
}).strict();

export const projectWorkspaceV1Schema = z.object({
  schemaVersion: z.literal(projectWorkspaceV1SchemaVersion),
  workspaceId: opaqueIdSchema,
  project: projectSummarySchema,
  contents: z.array(contentWorkspaceSchema).min(1).max(100),
  compatibility: projectCompatibilityInfoSchema,
  generation: z.number().int().nonnegative(),
  viewDigest: digestSchema,
  generatedAt: isoDateTimeSchema,
  links: projectWorkspaceLinksSchema
}).strict();

export type ProjectCompatibilityMode = z.infer<typeof projectCompatibilityModeSchema>;
export type ProjectCompatibilityInfo = z.infer<typeof projectCompatibilityInfoSchema>;
export type ProjectSummary = z.infer<typeof projectSummarySchema>;
export type ContentRevisionView = z.infer<typeof contentRevisionViewSchema>;
export type ContentBriefView = z.infer<typeof contentBriefViewSchema>;
export type ProductionSelectionView = z.infer<typeof productionSelectionViewSchema>;
export type FileReferenceView = z.infer<typeof fileReferenceViewSchema>;
export type ApprovalSummary = z.infer<typeof approvalSummarySchema>;
export type PublishAttemptView = z.infer<typeof publishAttemptViewSchema>;
export type PublicationView = z.infer<typeof publicationViewSchema>;
export type ChannelPostView = z.infer<typeof channelPostViewSchema>;
export type ContentWorkspace = z.infer<typeof contentWorkspaceSchema>;
export type ProjectWorkspaceV1 = z.infer<typeof projectWorkspaceV1Schema>;
