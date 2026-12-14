import type {
  ContentBriefView,
  ContentRevisionView,
  ProductionSelectionView,
  ProjectCompatibilityInfo,
  ProjectSummary,
  WorkspaceRole
} from '@maxsocial/shared';

export type LegacyProjectRevisionRecord = {
  id: string;
  ordinal: number;
  parentRevisionId: string | null;
  brief: unknown;
  sourceIds: unknown;
  contentDigest: string;
  productionDigest: string;
  confirmedAt: Date | string | null;
  createdAt: Date | string;
};

export type LegacyProjectSourceRecord = {
  id: string;
  snapshot: unknown;
  snapshotDigest: string;
  createdAt: Date | string;
};

export type LegacyContentProjectRecord = {
  id: string;
  workspaceId: string;
  title: string;
  status: string;
  currentStage: string | null;
  generation: number;
  headRevisionId: string | null;
  confirmedRevisionId: string | null;
  headRevision: LegacyProjectRevisionRecord | null;
  confirmedRevision: LegacyProjectRevisionRecord | null;
  sourceSnapshots: LegacyProjectSourceRecord[];
  resolvedProductionSelection?: ProductionSelectionView | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

export type ExplicitProjectGrouping = {
  id: string;
  aliases?: string[];
  name: string;
  contentIds: string[];
  native: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
};

export type CompatibilityContentProjection = {
  id: string;
  projectId: string;
  name: string;
  contentType: 'video' | 'image_post' | 'article' | 'audio' | 'mixed' | 'unknown';
  language: string;
  phase: 'brief_pending' | 'planning' | 'producing' | 'reviewing' | 'release_preparation' | 'publishing' | 'published' | 'archived';
  generation: number;
  headRevision: ContentRevisionView | null;
  confirmedRevision: ContentRevisionView | null;
  brief: ContentBriefView | null;
  productionSelection: ProductionSelectionView | null;
  sources: Array<{
    id: string;
    title: string;
    url: string | null;
    capturedAt: string;
    content: string;
    snapshotDigest: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

export type ProjectCompatibilityProjection = {
  project: ProjectSummary | null;
  contents: CompatibilityContentProjection[];
  compatibility: ProjectCompatibilityInfo;
  generation: number;
};

function projectPermissionsForRole(role: WorkspaceRole): ProjectSummary['permissions'] {
  const canOperate = ['owner', 'admin', 'editor', 'operator'].includes(role);
  const canAdmin = ['owner', 'admin'].includes(role);
  return {
    read: true,
    edit: canOperate,
    execute: canOperate,
    approve: canOperate,
    publish: canAdmin || role === 'operator',
    archive: canOperate
  };
}

export function projectCompatibilityProjector(input: {
  workspaceId: string;
  requestedProjectId: string;
  role: WorkspaceRole;
  contentProjects: LegacyContentProjectRecord[];
  explicitProject?: ExplicitProjectGrouping | null;
}): ProjectCompatibilityProjection {
  const ordered = [...input.contentProjects].sort((left, right) => left.id.localeCompare(right.id));
  const warnings: ProjectCompatibilityInfo['warnings'] = [];
  const duplicateIds = ordered.filter((item, index) => ordered.findIndex((candidate) => candidate.id === item.id) !== index);
  const crossWorkspace = ordered.filter((item) => item.workspaceId !== input.workspaceId);

  if (duplicateIds.length || crossWorkspace.length) {
    if (duplicateIds.length) warnings.push({ code: 'DUPLICATE_CONTENT_ID', message: 'Compatibility input contains duplicate Content IDs.' });
    if (crossWorkspace.length) warnings.push({ code: 'WORKSPACE_SCOPE_VIOLATION', message: 'Compatibility input crosses workspace boundaries.' });
    return unresolvedProjection('orphaned', ordered, warnings);
  }

  let selected = ordered;
  let mode: ProjectCompatibilityInfo['mode'];
  let projectId = input.requestedProjectId;
  let projectName: string;
  let createdAt: string;
  let updatedAt: string;

  if (input.explicitProject) {
    const expectedIds = [...new Set(input.explicitProject.contentIds)].sort();
    const available = new Map(ordered.map((content) => [content.id, content]));
    selected = expectedIds.flatMap((id) => available.get(id) ?? []);
    const requestMatches = input.explicitProject.id === input.requestedProjectId
      || input.explicitProject.aliases?.includes(input.requestedProjectId) === true;
    if (!requestMatches || selected.length !== expectedIds.length) {
      warnings.push({ code: 'PROJECT_CONTENT_REFERENCE_MISSING', message: 'The explicit Project references an unavailable Content.' });
      return unresolvedProjection('orphaned', selected, warnings, input.explicitProject.id);
    }
    if (input.explicitProject.id !== input.requestedProjectId) {
      warnings.push({ code: 'PROJECT_ID_ALIAS_RESOLVED', message: 'A legacy Content ID was resolved to its stable compatibility Project.' });
    }
    mode = input.explicitProject.native ? 'native' : 'derived';
    projectId = input.explicitProject.id;
    projectName = input.explicitProject.name;
    createdAt = toIso(input.explicitProject.createdAt);
    updatedAt = toIso(input.explicitProject.updatedAt);
  } else if (ordered.length === 1 && ordered[0]?.id === input.requestedProjectId) {
    mode = 'legacy_1to1';
    projectName = ordered[0].title;
    createdAt = toIso(ordered[0].createdAt);
    updatedAt = toIso(ordered[0].updatedAt);
  } else if (ordered.length > 1) {
    warnings.push({ code: 'PROJECT_GROUPING_AMBIGUOUS', message: 'Multiple Contents require an explicit stable Project relationship.' });
    return unresolvedProjection('ambiguous', ordered, warnings);
  } else {
    warnings.push({ code: 'PROJECT_NOT_FOUND', message: 'No compatible Content exists for this Project ID.' });
    return unresolvedProjection('orphaned', ordered, warnings);
  }

  const contents = selected.map((content) => projectContent(content, projectId));
  const broken = contents.filter((content) => !content.headRevision || !content.brief);
  if (broken.length) {
    warnings.push({ code: 'CONTENT_REVISION_UNRESOLVED', message: 'At least one Content has no valid head revision.' });
    mode = 'orphaned';
  }

  const allArchived = selected.length > 0 && selected.every((content) => content.status === 'archived');
  return {
    project: {
      id: projectId,
      name: projectName,
      status: allArchived ? 'archived' : 'active',
      contentCount: contents.length,
      createdAt,
      updatedAt,
      permissions: projectPermissionsForRole(input.role)
    },
    contents,
    compatibility: {
      mode,
      sourceEntityType: input.explicitProject ? 'ProjectCompatibilityGrouping' : 'ContentProject',
      sourceEntityIds: selected.map((content) => content.id),
      warnings
    },
    generation: Math.max(0, ...selected.map((content) => content.generation))
  };
}

function unresolvedProjection(
  mode: 'ambiguous' | 'orphaned',
  contents: LegacyContentProjectRecord[],
  warnings: ProjectCompatibilityInfo['warnings'],
  projectId?: string
): ProjectCompatibilityProjection {
  return {
    project: null,
    contents: contents.map((content) => projectContent(content, projectId ?? content.id)),
    compatibility: {
      mode,
      sourceEntityType: 'ContentProject',
      sourceEntityIds: contents.map((content) => content.id),
      warnings
    },
    generation: Math.max(0, ...contents.map((content) => content.generation))
  };
}

function projectContent(content: LegacyContentProjectRecord, projectId: string): CompatibilityContentProjection {
  const headRevision = mapRevision(content.headRevision);
  const confirmedRevision = mapRevision(content.confirmedRevision);
  const brief = normalizeBrief(content.headRevision?.brief);
  return {
    id: content.id,
    projectId,
    name: content.title,
    contentType: contentTypeFromFormat(brief?.creationPreset, brief?.format),
    language: brief?.language ?? 'und',
    phase: contentPhase(content),
    generation: content.generation,
    headRevision,
    confirmedRevision,
    brief: brief ? {
      topic: brief.topic,
      objective: brief.objective,
      audience: brief.audience,
      coreArgument: brief.coreArgument,
      angle: brief.angle,
      platforms: brief.platforms,
      language: brief.language,
      creationPreset: brief.creationPreset
    } : null,
    productionSelection: content.resolvedProductionSelection ?? null,
    sources: content.sourceSnapshots.map(mapSource).sort((left, right) => left.id.localeCompare(right.id)),
    createdAt: toIso(content.createdAt),
    updatedAt: toIso(content.updatedAt)
  };
}

function mapRevision(revision: LegacyProjectRevisionRecord | null): ContentRevisionView | null {
  if (!revision || !isDigest(revision.contentDigest) || !isDigest(revision.productionDigest)) return null;
  const sourceIds = stringArray(revision.sourceIds);
  if (!sourceIds) return null;
  return {
    id: revision.id,
    ordinal: revision.ordinal,
    parentRevisionId: revision.parentRevisionId,
    contentDigest: revision.contentDigest,
    productionDigest: revision.productionDigest,
    sourceIds: [...sourceIds].sort(),
    confirmedAt: revision.confirmedAt ? toIso(revision.confirmedAt) : null,
    createdAt: toIso(revision.createdAt)
  };
}

function mapSource(source: LegacyProjectSourceRecord) {
  const snapshot = record(source.snapshot);
  return {
    id: source.id,
    title: stringValue(snapshot?.title),
    url: nullableUrl(snapshot?.url),
    capturedAt: validDate(snapshot?.capturedAt) ? String(snapshot?.capturedAt) : toIso(source.createdAt),
    content: stringValue(snapshot?.content),
    snapshotDigest: source.snapshotDigest
  };
}

type NormalizedBrief = ContentBriefView & { format: string };
function normalizeBrief(value: unknown): NormalizedBrief | null {
  const brief = record(value);
  if (!brief || typeof brief.topic !== 'string') return null;
  return {
    topic: brief.topic,
    objective: stringValue(brief.objective),
    audience: stringValue(brief.audience),
    coreArgument: stringValue(brief.coreArgument),
    angle: stringValue(brief.angle),
    platforms: stringArray(brief.platforms) ?? [],
    language: typeof brief.language === 'string' && brief.language ? brief.language : 'und',
    creationPreset: typeof brief.creationPreset === 'string' && brief.creationPreset ? brief.creationPreset : null,
    format: typeof brief.format === 'string' ? brief.format : ''
  };
}

function contentTypeFromFormat(preset: string | null | undefined, format: string | undefined): CompatibilityContentProjection['contentType'] {
  const value = `${preset ?? ''} ${format ?? ''}`.toLowerCase();
  if (value.includes('video')) return 'video';
  if (value.includes('image') || value.includes('carousel')) return 'image_post';
  if (value.includes('article')) return 'article';
  if (value.includes('audio')) return 'audio';
  if (value.includes('mixed')) return 'mixed';
  return 'unknown';
}

function contentPhase(content: LegacyContentProjectRecord): CompatibilityContentProjection['phase'] {
  if (content.status === 'archived') return 'archived';
  if (!content.headRevisionId || content.headRevisionId !== content.confirmedRevisionId) return 'brief_pending';
  if (content.status === 'generating' || content.currentStage === 'preview') return 'producing';
  if (content.status === 'reviewing') return 'reviewing';
  if (content.status === 'approved' || content.currentStage === 'release') return 'release_preparation';
  return 'planning';
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : null;
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function nullableUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  try { return new URL(value).toString(); } catch { return null; }
}

function validDate(value: unknown): boolean {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function isDigest(value: string): boolean {
  return /^[a-f0-9]{64}$/.test(value);
}
