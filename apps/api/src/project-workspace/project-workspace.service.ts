import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type {
  ApprovalSummary,
  ContentWorkspace,
  FileReferenceView,
  ProductionSelectionView,
  ProjectWorkspaceV1,
  WorkspaceRole
} from '@maxsocial/shared';

import { canonicalDigest } from '../creator-projects/creator-contract.js';
import { fileDependencyDigest } from '../creator-projects/creator-files.js';
import { contentVersionDependencyDigest } from '../projects/creator-release-compat.js';
import { PrismaService } from '../prisma.service.js';
import { handoffItemsSchema } from '../publishing/manual-handoff.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { parseProjectWorkspaceV1 } from './project-workspace.contract.js';
import {
  projectCompatibilityProjector,
  type ExplicitProjectGrouping,
  type LegacyContentProjectRecord
} from './project-compatibility.projector.js';
import {
  deriveChannelPosts,
  type LegacyPublishAuditRecord,
  type LegacyPublishJobRecord,
  type LegacyReleaseSnapshotRecord
} from './project-publishing.projector.js';

export const projectWorkspaceQueryLimits = Object.freeze({
  contents: 100,
  sources: 50,
  files: 200,
  tasks: 20,
  eventsPerTask: 40,
  artifactsPerTask: 100,
  approvals: 200,
  variants: 200,
  channelPosts: 100,
  packages: 50,
  jobs: 200,
  auditEvents: 5000,
  metricsPerJob: 100,
  validations: 200,
  aggregateFiles: 2000,
  aggregateTasks: 1000,
  aggregateApprovals: 2000,
  aggregateVariants: 2000,
  aggregatePackages: 1000,
  aggregateJobs: 2000,
  aggregateValidations: 2000
});

const projectInclude = {
  headRevision: true,
  confirmedRevision: true,
  sourceSnapshots: { orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }], take: projectWorkspaceQueryLimits.sources + 1 }
} satisfies Prisma.ContentProjectInclude;

const fileReferenceInclude = {
  file: true,
  version: { include: { projectRevision: { select: { projectId: true, workspaceId: true } } } }
} satisfies Prisma.FileReferenceInclude;

const taskInclude = {
  projectRevision: { select: { projectId: true, workspaceId: true } },
  runs: { orderBy: [{ startedAt: 'desc' as const }, { id: 'desc' as const }], take: 1 },
  events: { orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], take: projectWorkspaceQueryLimits.eventsPerTask },
  artifacts: {
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    take: projectWorkspaceQueryLimits.artifactsPerTask + 1,
    include: {
      fileVersion: {
        select: {
          id: true,
          fileId: true,
          workspaceId: true,
          projectRevisionId: true,
          projectRevision: { select: { projectId: true, workspaceId: true } }
        }
      }
    }
  }
} satisfies Prisma.AgentTaskInclude;

type AggregateProject = Prisma.ContentProjectGetPayload<{ include: typeof projectInclude }>;
type AggregateFileReference = Prisma.FileReferenceGetPayload<{ include: typeof fileReferenceInclude }>;
type AggregateTask = Prisma.AgentTaskGetPayload<{ include: typeof taskInclude }>;
type AggregateReviewDecision = Prisma.ReviewDecisionGetPayload<Record<string, never>>;
type AggregateVariant = Prisma.ContentVariantGetPayload<Record<string, never>>;

type ProjectWorkspaceSnapshot = {
  workspaceId: string;
  requestedProjectId: string;
  explicitProject: ExplicitProjectGrouping | null;
  projects: AggregateProject[];
  files: AggregateFileReference[];
  tasks: AggregateTask[];
  decisions: AggregateReviewDecision[];
  variants: AggregateVariant[];
  packages: LegacyReleaseSnapshotRecord[];
  jobs: LegacyPublishJobRecord[];
  validations: Array<{ variantId: string; status: string; issues: unknown; validatedAt: Date }>;
  productionSelections: Map<string, { value: ProductionSelectionView | null; warning: string | null }>;
};

@Injectable()
export class ProjectWorkspaceService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async getWorkspace(userId: string, workspaceId: string, projectId: string): Promise<ProjectWorkspaceV1> {
    const membership = await this.workspaceAccess.requireMembership(userId, workspaceId);
    const snapshot = await this.prisma.$transaction(async (tx) => loadWorkspaceSnapshot(tx, workspaceId, projectId));
    return createProjectWorkspaceV1(snapshot, membership.role);
  }
}

async function loadWorkspaceSnapshot(tx: Prisma.TransactionClient, workspaceId: string, projectId: string): Promise<ProjectWorkspaceSnapshot> {
  const grouping = await resolveContentGrouping(tx, workspaceId, projectId);
  const projects = grouping.projects;
  const contentIds = projects.map((project) => project.id);
  if (projects.some((project) => !project.headRevision)) throw new ConflictException('CONTENT_REVISION_UNRESOLVED');
  for (const project of projects) assertAggregateLimit(`sources for Content ${project.id}`, project.sourceSnapshots, projectWorkspaceQueryLimits.sources);

  const [files, tasks, decisions, variants, packages, validations] = await Promise.all([
    tx.fileReference.findMany({
      where: { workspaceId, projectId: { in: contentIds }, NOT: { role: { startsWith: 'library_' } } },
      include: fileReferenceInclude,
      orderBy: [{ projectId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: projectWorkspaceQueryLimits.aggregateFiles + 1
    }),
    tx.agentTask.findMany({
      where: { workspaceId, projectId: { in: contentIds }, kind: { not: 'project_copilot' } },
      include: taskInclude,
      orderBy: [{ projectId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: projectWorkspaceQueryLimits.aggregateTasks + 1
    }),
    tx.reviewDecision.findMany({
      where: { workspaceId, projectId: { in: contentIds } },
      orderBy: [{ projectId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: projectWorkspaceQueryLimits.aggregateApprovals + 1
    }),
    tx.contentVariant.findMany({
      where: { workspaceId, projectId: { in: contentIds } },
      orderBy: [{ projectId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take: projectWorkspaceQueryLimits.aggregateVariants + 1
    }),
    tx.publishPackage.findMany({
      where: { workspaceId, projectId: { in: contentIds } },
      orderBy: [{ projectId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: projectWorkspaceQueryLimits.aggregatePackages + 1
    }),
    tx.contentValidation.findMany({
      where: { workspaceId, variant: { projectId: { in: contentIds } } },
      orderBy: [{ validatedAt: 'desc' }, { id: 'desc' }],
      take: projectWorkspaceQueryLimits.aggregateValidations + 1
    })
  ]);
  assertAggregateLimit('files', files, projectWorkspaceQueryLimits.aggregateFiles);
  assertAggregateLimit('tasks', tasks, projectWorkspaceQueryLimits.aggregateTasks);
  assertAggregateLimit('approvals', decisions, projectWorkspaceQueryLimits.aggregateApprovals);
  assertAggregateLimit('variants', variants, projectWorkspaceQueryLimits.aggregateVariants);
  assertAggregateLimit('packages', packages, projectWorkspaceQueryLimits.aggregatePackages);
  assertAggregateLimit('validations', validations, projectWorkspaceQueryLimits.aggregateValidations);
  assertPrimaryBindings(workspaceId, files, tasks);

  const decisionFileVersionIds = [...new Set(decisions.flatMap((decision) => decision.fileVersionId ?? []))];
  const decisionContentVersionIds = [...new Set(decisions.flatMap((decision) => decision.contentVersionId ?? []))];
  assertIdLimit('approval FileVersion pins', decisionFileVersionIds, projectWorkspaceQueryLimits.aggregateApprovals);
  assertIdLimit('approval ContentVersion pins', decisionContentVersionIds, projectWorkspaceQueryLimits.aggregateApprovals);
  const [decisionFileVersions, decisionContentVersions] = await Promise.all([
    decisionFileVersionIds.length ? tx.fileVersion.findMany({
      where: { id: { in: decisionFileVersionIds }, workspaceId },
      select: { id: true, workspaceId: true, projectRevision: { select: { projectId: true, workspaceId: true } } }
    }) : [],
    decisionContentVersionIds.length ? tx.contentVersion.findMany({
      where: { id: { in: decisionContentVersionIds }, variant: { workspaceId } },
      select: { id: true, variant: { select: { projectId: true, workspaceId: true } } }
    }) : []
  ]);
  assertApprovalBindings(workspaceId, decisions, decisionFileVersions, decisionContentVersions);

  const packageIds = packages.map((item) => item.id);
  const parsedItems = packages.map((item) => ({ packageId: item.id, result: handoffItemsSchema.safeParse(item.packageItems) }));
  const variantProjects = new Map(variants.map((variant) => [variant.id, variant.projectId]));
  for (const item of packages) {
    const parsed = parsedItems.find((candidate) => candidate.packageId === item.id)?.result;
    if (parsed?.success && parsed.data.some((entry) => variantProjects.get(entry.variantId) !== item.projectId)) {
      throw new ConflictException(`PROJECT_WORKSPACE_BINDING_INVALID:PublishPackage:${item.id}`);
    }
  }
  const productionTaskIds = [...new Set(parsedItems.flatMap((item) => item.result.success
    ? item.result.data.flatMap((entry) => entry.productionTaskId ?? [])
    : []))];
  const assetIds = [...new Set(parsedItems.flatMap((item) => item.result.success
    ? item.result.data.flatMap((entry) => entry.media.map((media) => media.assetId))
    : []))];
  assertIdLimit('production task pins', productionTaskIds, projectWorkspaceQueryLimits.aggregateJobs);
  assertIdLimit('asset pins', assetIds, projectWorkspaceQueryLimits.aggregateFiles);
  const [publishJobs, packagePinTasks, packageAssets] = await Promise.all([
    packageIds.length ? tx.publishJob.findMany({
      where: { workspaceId, publishPackageId: { in: packageIds } },
      include: {
        channel: true,
        metricSnapshots: {
          orderBy: [{ snapshotAt: 'asc' }, { id: 'asc' }],
          take: projectWorkspaceQueryLimits.metricsPerJob + 1
        }
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: projectWorkspaceQueryLimits.aggregateJobs + 1
    }) : [],
    productionTaskIds.length ? tx.agentTask.findMany({
      where: { workspaceId, projectId: { in: contentIds }, id: { in: productionTaskIds } },
      select: {
        id: true,
        projectId: true,
        projectRevisionId: true,
        projectRevision: { select: { projectId: true, workspaceId: true } }
      },
      take: projectWorkspaceQueryLimits.aggregateJobs + 1
    }) : [],
    assetIds.length ? tx.asset.findMany({
      where: { workspaceId, projectId: { in: contentIds }, id: { in: assetIds } },
      select: {
        id: true,
        projectId: true,
        agentArtifact: {
          select: {
            fileVersion: {
              select: {
                id: true,
                workspaceId: true,
                projectRevision: { select: { projectId: true, workspaceId: true } }
              }
            }
          }
        }
      },
      take: projectWorkspaceQueryLimits.aggregateFiles + 1
    }) : []
  ]);
  assertAggregateLimit('publish jobs', publishJobs, projectWorkspaceQueryLimits.aggregateJobs);
  assertAggregateLimit('package task pins', packagePinTasks, projectWorkspaceQueryLimits.aggregateJobs);
  assertAggregateLimit('package asset pins', packageAssets, projectWorkspaceQueryLimits.aggregateFiles);
  for (const task of packagePinTasks) {
    if (task.projectRevisionId && (task.projectRevision?.projectId !== task.projectId || task.projectRevision.workspaceId !== workspaceId)) {
      throw new ConflictException(`PROJECT_WORKSPACE_BINDING_INVALID:AgentTask:${task.id}`);
    }
  }
  for (const asset of packageAssets) {
    const version = asset.agentArtifact?.fileVersion;
    if (version && (version.workspaceId !== workspaceId || version.projectRevision.projectId !== asset.projectId || version.projectRevision.workspaceId !== workspaceId)) {
      throw new ConflictException(`PROJECT_WORKSPACE_BINDING_INVALID:Asset:${asset.id}`);
    }
  }
  for (const task of tasks) {
    assertAggregateLimit(`artifacts for Task ${task.id}`, task.artifacts, projectWorkspaceQueryLimits.artifactsPerTask);
  }
  for (const job of publishJobs) assertAggregateLimit(`metrics for PublishJob ${job.id}`, job.metricSnapshots, projectWorkspaceQueryLimits.metricsPerJob);
  const jobIds = publishJobs.map((item) => item.id);
  const auditEvents = jobIds.length || packageIds.length ? await tx.auditEvent.findMany({
    where: { workspaceId, OR: [
      {
        entityType: 'PublishJob',
        entityId: { in: jobIds },
        action: { in: [
          'publish_handoff.recorded',
          'publish_job.external_delivery_dry_run',
          'publish_job.external_delivery_mock_run',
          'publish_job.external_delivery_live_run',
          'publish_job.external_delivery_safe_skip'
        ] }
      },
      { entityType: 'PublishPackage', entityId: { in: packageIds }, action: 'publish_package.created' }
    ] },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: projectWorkspaceQueryLimits.auditEvents + 1
  }) : [];
  assertAggregateLimit('audit events', auditEvents, projectWorkspaceQueryLimits.auditEvents);

  const productionSelections = await resolveProductionSelections(tx, workspaceId, projects);
  const taskMap = new Map(packagePinTasks.map((task) => [task.id, task]));
  const assetMap = new Map(packageAssets.map((asset) => [asset.id, asset]));
  return {
    workspaceId,
    requestedProjectId: projectId,
    explicitProject: grouping.explicitProject,
    projects,
    files,
    tasks,
    decisions,
    variants,
    packages: packages.filter((item): item is typeof item & { projectId: string } => item.projectId !== null).map((item) => {
      const parsed = parsedItems.find((candidate) => candidate.packageId === item.id)?.result;
      const revisionIds = parsed?.success
        ? [...new Set(parsed.data.flatMap((entry) => {
          const task = entry.productionTaskId ? taskMap.get(entry.productionTaskId) : null;
          return task?.projectId === item.projectId ? task.projectRevisionId ?? [] : [];
        }))]
        : [];
      const derivedFilePins = parsed?.success ? Object.fromEntries(parsed.data.map((entry) => [
        entry.variantId,
        [...new Set(entry.media.flatMap((media) => {
          const asset = assetMap.get(media.assetId);
          return asset?.projectId === item.projectId ? asset.agentArtifact?.fileVersion?.id ?? [] : [];
        }))].sort()
      ])) : {};
      const auditedFilePins = packageFileVersionPins(item.id, auditEvents);
      const filePins = Object.fromEntries(Object.keys({ ...derivedFilePins, ...auditedFilePins }).map((variantId) => [
        variantId,
        [...new Set([...(derivedFilePins[variantId] ?? []), ...(auditedFilePins[variantId] ?? [])])].sort()
      ]));
      return {
        id: item.id,
        workspaceId: item.workspaceId,
        contentId: item.projectId,
        contentRevisionId: revisionIds.length === 1 ? revisionIds[0] ?? null : packageRevisionId(item.id, auditEvents),
        status: item.status,
        packageItems: item.packageItems,
        resolvedFileVersionIdsByVariant: filePins,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
      };
    }),
    jobs: publishJobs.map((item) => ({
      id: item.id,
      workspaceId: item.workspaceId,
      publishPackageId: item.publishPackageId,
      channelId: item.channelId,
      platform: item.platform,
      targetAccount: item.targetAccount,
      provider: item.provider,
      status: item.status,
      rootJobId: item.rootJobId,
      retryOfJobId: item.retryOfJobId,
      failureReason: item.failureReason,
      releaseUrl: item.releaseUrl,
      externalId: item.externalId,
      publishedAt: item.publishedAt,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      channel: item.channel ? {
        id: item.channel.id,
        platform: item.channel.platform,
        accountName: item.channel.accountName,
        accountHandle: item.channel.accountHandle
      } : null,
      auditEvents: auditEvents.filter((event) => event.entityId === item.id).map((event): LegacyPublishAuditRecord => ({
        id: event.id,
        action: event.action,
        entityId: event.entityId,
        metadata: event.metadata,
        createdAt: event.createdAt
      })),
      metricSnapshots: item.metricSnapshots.map((metric) => ({ id: metric.id, publishJobId: metric.publishJobId, snapshotAt: metric.snapshotAt }))
    })),
    validations: validations.map((item) => ({ variantId: item.variantId, status: item.status, issues: item.issues, validatedAt: item.validatedAt })),
    productionSelections
  };
}

export function createProjectWorkspaceV1(snapshot: ProjectWorkspaceSnapshot, role: WorkspaceRole, generatedAt = new Date()): ProjectWorkspaceV1 {
  const legacyRecords: LegacyContentProjectRecord[] = snapshot.projects.map((project) => ({
    id: project.id,
    workspaceId: project.workspaceId,
    title: project.title,
    status: project.status,
    currentStage: project.currentStage,
    generation: project.generation,
    headRevisionId: project.headRevisionId,
    confirmedRevisionId: project.confirmedRevisionId,
    headRevision: project.headRevision,
    confirmedRevision: project.confirmedRevision,
    sourceSnapshots: project.sourceSnapshots,
    resolvedProductionSelection: snapshot.productionSelections.get(project.id)?.value ?? null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt
  }));
  const compatibility = projectCompatibilityProjector({
    workspaceId: snapshot.workspaceId,
    requestedProjectId: snapshot.requestedProjectId,
    role,
    contentProjects: legacyRecords,
    explicitProject: snapshot.explicitProject
  });
  if (!compatibility.project || compatibility.contents.some((content) => !content.headRevision || !content.brief)) {
    throw new ConflictException('CONTENT_REVISION_UNRESOLVED');
  }

  const contents: ContentWorkspace[] = compatibility.contents.map((projectedContent) => {
    const contentFiles = snapshot.files.filter((item) => item.projectId === projectedContent.id);
    const contentTasks = snapshot.tasks.filter((item) => item.projectId === projectedContent.id);
    const contentDecisions = snapshot.decisions.filter((item) => item.projectId === projectedContent.id);
    const contentVariants = snapshot.variants.filter((item) => item.projectId === projectedContent.id);
    const contentPackages = snapshot.packages.filter((item) => item.contentId === projectedContent.id);
    const packageIds = new Set(contentPackages.map((item) => item.id));
    const contentJobs = snapshot.jobs.filter((item) => packageIds.has(item.publishPackageId));
    const variantIds = new Set(contentVariants.map((item) => item.id));
    const contentValidations = snapshot.validations.filter((item) => variantIds.has(item.variantId));
    assertAggregateLimit(`files for Content ${projectedContent.id}`, contentFiles, projectWorkspaceQueryLimits.files);
    assertAggregateLimit(`tasks for Content ${projectedContent.id}`, contentTasks, projectWorkspaceQueryLimits.tasks);
    assertAggregateLimit(`approvals for Content ${projectedContent.id}`, contentDecisions, projectWorkspaceQueryLimits.approvals);
    assertAggregateLimit(`variants for Content ${projectedContent.id}`, contentVariants, projectWorkspaceQueryLimits.variants);
    assertAggregateLimit(`packages for Content ${projectedContent.id}`, contentPackages, projectWorkspaceQueryLimits.packages);
    assertAggregateLimit(`jobs for Content ${projectedContent.id}`, contentJobs, projectWorkspaceQueryLimits.jobs);
    assertAggregateLimit(`validations for Content ${projectedContent.id}`, contentValidations, projectWorkspaceQueryLimits.validations);
    const publishing = deriveChannelPosts({
      workspaceId: snapshot.workspaceId,
      contentId: projectedContent.id,
      packages: contentPackages,
      jobs: contentJobs,
      validations: contentValidations
    });
    assertAggregateLimit(`channel posts for Content ${projectedContent.id}`, publishing.channelPosts, projectWorkspaceQueryLimits.channelPosts);
    const activeTask = contentTasks.find((task) => ['pending', 'queued', 'claimed', 'running'].includes(task.status)) ?? null;
    const blockers = compatibility.compatibility.warnings.map((item) => ({ code: item.code, message: item.message }));
    blockers.push(...publishing.warnings.map((item) => ({ code: item.code, message: item.message })));
    const selection = snapshot.productionSelections.get(projectedContent.id);
    if (selection?.warning) blockers.push({ code: 'PRODUCTION_SELECTION_UNRESOLVED', message: selection.warning });
    const phase = contentPhase(projectedContent.phase, publishing.channelPosts);
    return {
      ...projectedContent,
      headRevision: projectedContent.headRevision!,
      brief: projectedContent.brief!,
      phase,
      files: mapFiles(snapshot.workspaceId, contentFiles),
      execution: {
        activeTaskId: activeTask?.id ?? null,
        tasks: mapTasks(snapshot.workspaceId, projectedContent.id, contentTasks),
        historyHref: `/workspaces/${snapshot.workspaceId}/content-projects/${projectedContent.id}/tasks`
      },
      approval: mapApproval(contentDecisions, contentFiles, contentVariants),
      channelPosts: publishing.channelPosts,
      blockers: uniqueBlockers(blockers),
      nextActions: projectWorkspaceNextActions(snapshot.workspaceId, projectedContent.id, phase, activeTask?.id ?? null),
      productionSelection: selection?.value ?? null
    };
  });
  const project = {
    ...compatibility.project,
    status: projectStatus(snapshot.projects, contents)
  };
  const canonicalProjectId = compatibility.project.id;
  const links = {
    self: `/workspaces/${snapshot.workspaceId}/projects/${canonicalProjectId}/workspace`,
    messages: `/workspaces/${snapshot.workspaceId}/projects/${canonicalProjectId}/messages`,
    taskHistory: `/workspaces/${snapshot.workspaceId}/projects/${canonicalProjectId}/tasks`,
    fileHistory: `/workspaces/${snapshot.workspaceId}/projects/${canonicalProjectId}/files`,
    publicationHistory: `/workspaces/${snapshot.workspaceId}/projects/${canonicalProjectId}/publications`,
    metrics: `/workspaces/${snapshot.workspaceId}/projects/${canonicalProjectId}/metrics`
  };
  const digestInput = {
    schemaVersion: 'maxsocial.project-workspace.v1',
    workspaceId: snapshot.workspaceId,
    project,
    contents,
    compatibility: compatibility.compatibility,
    generation: compatibility.generation,
    links
  };
  return parseProjectWorkspaceV1({
    ...digestInput,
    viewDigest: canonicalDigest(digestInput),
    generatedAt: generatedAt.toISOString()
  });
}

function mapFiles(workspaceId: string, references: AggregateFileReference[]): FileReferenceView[] {
  return references.map((reference) => ({
    referenceId: reference.id,
    role: reference.role,
    ownerKind: reference.ownerKind,
    ownerKey: reference.ownerKey,
    file: {
      id: reference.file.id,
      name: reference.file.defaultName,
      kind: reference.file.kind,
      headVersionId: reference.file.headVersionId
    },
    version: {
      id: reference.version.id,
      ordinal: reference.version.ordinal,
      filename: reference.version.filename,
      contentType: reference.version.contentType,
      byteSize: reference.version.byteSize,
      sha256: reference.version.sha256,
      productionDigest: reference.version.productionDigest,
      taskId: reference.version.taskId,
      runId: reference.version.runId,
      projectRevisionId: reference.version.projectRevisionId
    },
    isHead: reference.file.headVersionId === reference.version.id,
    download: {
      href: `/workspaces/${workspaceId}/files/${reference.file.id}/versions/${reference.version.id}/content?scopeReferenceId=${reference.id}`,
      expiresAt: null
    }
  })).sort((left, right) => left.referenceId.localeCompare(right.referenceId));
}

function mapTasks(workspaceId: string, projectId: string, tasks: AggregateTask[]): ContentWorkspace['execution']['tasks'] {
  return tasks.map((task) => ({
    id: task.id,
    kind: task.kind,
    status: task.status,
    projectRevisionId: task.projectRevisionId,
    inputDigest: validDigest(task.inputDigest) ? task.inputDigest : null,
    rootTaskId: task.rootTaskId,
    retryOfTaskId: task.retryOfTaskId,
    latestRun: task.runs[0] ? {
      id: task.runs[0].id,
      status: task.runs[0].status,
      startedAt: task.runs[0].startedAt.toISOString(),
      completedAt: task.runs[0].completedAt?.toISOString() ?? null
    } : null,
    latestEvents: [...task.events].reverse().slice(0, 10).map((event) => ({
      id: event.id,
      level: event.level,
      message: event.message,
      createdAt: event.createdAt.toISOString()
    })),
    artifacts: task.artifacts.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      filename: artifact.filename,
      fileVersionId: artifact.fileVersion?.id ?? null,
      runId: artifact.runId
    }))
  })).sort((left, right) => left.id.localeCompare(right.id));
}

function mapApproval(decisions: AggregateReviewDecision[], files: AggregateFileReference[], variants: AggregateVariant[]): ApprovalSummary {
  const fileVersions = new Map(files.map((reference) => [reference.version.id, reference]));
  const currentFinals = files.filter((reference) => reference.role === 'final_video' && reference.file.headVersionId === reference.version.id);
  const currentFinalIds = [...new Set(currentFinals.map((reference) => reference.version.id))];
  const currentRevisionIds = [...new Set(currentFinals.map((reference) => reference.version.projectRevisionId))];
  const variantVersions = new Map(variants.flatMap((variant) => variant.currentVersionId ? [[variant.currentVersionId, variant.platform]] : []));
  const seen = new Set<string>();
  const subjects = decisions.map((decision) => {
    const subjectId = decision.fileVersionId ?? decision.contentVersionId;
    if (!subjectId) return null;
    const key = `${decision.subjectType}:${subjectId}:${decision.purpose}`;
    const first = !seen.has(key);
    seen.add(key);
    const reference = decision.fileVersionId ? fileVersions.get(decision.fileVersionId) : null;
    const current = first && (reference
      ? reference.file.headVersionId === reference.version.id
        && decision.contentDigest === reference.version.sha256
        && decision.dependencyDigest === fileDependencyDigest(reference.version, reference.role)
      : Boolean(
        decision.contentVersionId
        && variantVersions.has(decision.contentVersionId)
        && currentRevisionIds.length === 1
        && decision.dependencyDigest === contentVersionDependencyDigest({
          contentRevisionId: currentRevisionIds[0]!,
          platform: variantVersions.get(decision.contentVersionId)!,
          fileVersionIds: currentFinalIds
        })
      ));
    return {
      decisionId: decision.id,
      subjectType: decision.subjectType === 'content_version' ? 'content_version' as const : 'file_version' as const,
      subjectId,
      action: decision.action === 'reject' ? 'reject' as const : decision.action === 'revoke' ? 'revoke' as const : 'approve' as const,
      contentDigest: decision.contentDigest,
      dependencyDigest: decision.dependencyDigest,
      purpose: decision.purpose,
      actorUserId: decision.actorUserId,
      createdAt: decision.createdAt.toISOString(),
      current
    };
  }).filter((item): item is NonNullable<typeof item> => Boolean(item));
  const currentContentVersionIds = [...new Set(variants.flatMap((variant) => variant.currentVersionId ?? []))];
  const currentSubjects = subjects.filter((item) => item.current);
  const currentAction = (type: 'file_version' | 'content_version', id: string) => currentSubjects.find((item) => item.subjectType === type && item.subjectId === id)?.action;
  const rejected = currentSubjects.some((item) => item.action === 'reject');
  const fileApproved = currentFinalIds.length > 0 && currentFinalIds.every((id) => currentAction('file_version', id) === 'approve');
  const copyApproved = currentContentVersionIds.length === 0 || currentContentVersionIds.every((id) => currentAction('content_version', id) === 'approve');
  return {
    overall: rejected ? 'rejected' : fileApproved && copyApproved ? 'approved' : subjects.length ? 'stale' : 'not_ready',
    subjects
  };
}

async function resolveContentGrouping(tx: Prisma.TransactionClient, workspaceId: string, requestedProjectId: string): Promise<{
  projects: AggregateProject[];
  explicitProject: ExplicitProjectGrouping | null;
}> {
  let series = await tx.contentSeries.findFirst({ where: { id: requestedProjectId, workspaceId } });
  let requestedContent: AggregateProject | null = null;
  if (!series) {
    requestedContent = await tx.contentProject.findFirst({ where: { id: requestedProjectId, workspaceId }, include: projectInclude });
    if (!requestedContent) throw new NotFoundException('Project workspace not found.');
    if (!requestedContent.seriesId) return { projects: [requestedContent], explicitProject: null };
    series = await tx.contentSeries.findFirst({ where: { id: requestedContent.seriesId, workspaceId } });
    if (!series) throw new ConflictException('PROJECT_CONTENT_REFERENCE_MISSING');
  }

  const projects = await tx.contentProject.findMany({
    where: { workspaceId, seriesId: series.id },
    include: projectInclude,
    orderBy: { id: 'asc' },
    take: projectWorkspaceQueryLimits.contents + 1
  });
  assertAggregateLimit('contents', projects, projectWorkspaceQueryLimits.contents);
  if (!projects.length) throw new ConflictException('PROJECT_CONTENT_REFERENCE_MISSING');
  return {
    projects,
    explicitProject: {
      id: series.id,
      aliases: requestedProjectId === series.id ? [] : [requestedProjectId],
      name: series.name,
      contentIds: projects.map((project) => project.id),
      native: false,
      createdAt: series.createdAt,
      updatedAt: series.updatedAt
    }
  };
}

async function resolveProductionSelections(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  projects: AggregateProject[]
): Promise<ProjectWorkspaceSnapshot['productionSelections']> {
  const parsed = projects.map((project) => ({ projectId: project.id, selection: record(project.headRevision?.skillSelection ?? null) }));
  const skillVersionIds = [...new Set(parsed.flatMap(({ selection }) => typeof selection?.skillVersionId === 'string' ? [selection.skillVersionId] : []))];
  const templateVersionIds = [...new Set(parsed.flatMap(({ selection }) => typeof selection?.templateVersionId === 'string' ? [selection.templateVersionId] : []))];
  assertIdLimit('SkillVersion pins', skillVersionIds, projectWorkspaceQueryLimits.contents);
  assertIdLimit('TemplateVersion pins', templateVersionIds, projectWorkspaceQueryLimits.contents);
  const [skillVersions, templateVersions] = await Promise.all([
    skillVersionIds.length ? tx.skillVersion.findMany({ where: { id: { in: skillVersionIds }, workspaceId } }) : [],
    templateVersionIds.length ? tx.templateVersion.findMany({ where: { id: { in: templateVersionIds }, workspaceId } }) : []
  ]);
  const skillMap = new Map(skillVersions.map((version) => [version.id, version]));
  const templateMap = new Map(templateVersions.map((version) => [version.id, version]));
  return new Map(parsed.map(({ projectId, selection }) => [projectId, resolveProductionSelection(selection, skillMap, templateMap)]));
}

function resolveProductionSelection(
  selection: Record<string, unknown> | null,
  skillVersions: Map<string, { id: string; skillId: string; version: string; manifestDigest: string }>,
  templateVersions: Map<string, { id: string; templateId: string; skillVersionId: string | null; version: string; digest: string }>
) {
  const skillVersionId = typeof selection?.skillVersionId === 'string' ? selection.skillVersionId : null;
  const templateVersionId = typeof selection?.templateVersionId === 'string' ? selection.templateVersionId : null;
  if (!skillVersionId && !templateVersionId) return { value: null, warning: null };
  if (!skillVersionId || !templateVersionId) return { value: null, warning: 'Skill and Template version pins must both be present.' };
  const skillVersion = skillVersions.get(skillVersionId);
  const templateVersion = templateVersions.get(templateVersionId);
  if (!skillVersion || !templateVersion || (templateVersion.skillVersionId !== null && templateVersion.skillVersionId !== skillVersion.id)) {
    return { value: null, warning: 'Pinned Skill or Template version cannot be resolved in this workspace.' };
  }
  return {
    value: {
      skill: { id: skillVersion.skillId, versionId: skillVersion.id, version: skillVersion.version, manifestDigest: skillVersion.manifestDigest },
      template: { id: templateVersion.templateId, versionId: templateVersion.id, version: templateVersion.version, digest: templateVersion.digest },
      recipe: typeof selection?.recipeId === 'string' && typeof selection.recipeVersion === 'string'
        ? { id: selection.recipeId, version: selection.recipeVersion }
        : null
    } satisfies ProductionSelectionView,
    warning: null
  };
}

function packageRevisionId(packageId: string, auditEvents: Array<{ entityId: string | null; metadata: Prisma.JsonValue | null }>) {
  const event = auditEvents.find((item) => item.entityId === packageId);
  const metadata = record(event?.metadata ?? null);
  return typeof metadata?.contentRevisionId === 'string' ? metadata.contentRevisionId : null;
}

function packageFileVersionPins(packageId: string, auditEvents: Array<{ entityId: string | null; metadata: Prisma.JsonValue | null }>) {
  const event = auditEvents.find((item) => item.entityId === packageId);
  const metadata = record(event?.metadata ?? null);
  const raw = record(metadata?.resolvedFileVersionIdsByVariant ?? null);
  if (!raw) return {};
  return Object.fromEntries(Object.entries(raw).flatMap(([variantId, value]) =>
    Array.isArray(value) && value.every((item) => typeof item === 'string')
      ? [[variantId, [...new Set(value)].sort()]]
      : []
  ));
}

function projectStatus(projects: AggregateProject[], contents: ContentWorkspace[]): ProjectWorkspaceV1['project']['status'] {
  if (projects.length > 0 && projects.every((project) => project.status === 'archived')) return 'archived';
  if (contents.some((content) => content.channelPosts.some((post) => post.state === 'publishing'))) return 'publishing';
  if (contents.length > 0 && contents.every((content) => content.channelPosts.length > 0 && content.channelPosts.every((post) => post.state === 'published'))) return 'published';
  return 'active';
}

function assertAggregateLimit(name: string, records: readonly unknown[], maximum: number): void {
  if (records.length > maximum) throw new ConflictException(`PROJECT_WORKSPACE_QUERY_LIMIT_EXCEEDED:${name}:${maximum}`);
}

function assertIdLimit(name: string, ids: readonly string[], maximum: number): void {
  assertAggregateLimit(name, ids, maximum);
}

function assertPrimaryBindings(workspaceId: string, files: AggregateFileReference[], tasks: AggregateTask[]): void {
  for (const reference of files) {
    if (
      reference.workspaceId !== workspaceId
      || reference.file.workspaceId !== workspaceId
      || reference.version.workspaceId !== workspaceId
      || reference.version.fileId !== reference.fileId
      || reference.version.projectRevision.workspaceId !== workspaceId
      || reference.version.projectRevision.projectId !== reference.projectId
    ) {
      throw new ConflictException(`PROJECT_WORKSPACE_BINDING_INVALID:FileReference:${reference.id}`);
    }
  }
  for (const task of tasks) {
    if (task.projectRevisionId && (!task.projectRevision || task.projectRevision.workspaceId !== workspaceId || task.projectRevision.projectId !== task.projectId)) {
      throw new ConflictException(`PROJECT_WORKSPACE_BINDING_INVALID:AgentTask:${task.id}`);
    }
    for (const artifact of task.artifacts) {
      const version = artifact.fileVersion;
      if (version && (version.workspaceId !== workspaceId || version.projectRevision.workspaceId !== workspaceId || version.projectRevision.projectId !== task.projectId)) {
        throw new ConflictException(`PROJECT_WORKSPACE_BINDING_INVALID:AgentArtifact:${artifact.id}`);
      }
    }
  }
}

function assertApprovalBindings(
  workspaceId: string,
  decisions: AggregateReviewDecision[],
  fileVersions: Array<{ id: string; workspaceId: string; projectRevision: { projectId: string; workspaceId: string } }>,
  contentVersions: Array<{ id: string; variant: { projectId: string; workspaceId: string } }>
): void {
  const fileVersionMap = new Map(fileVersions.map((version) => [version.id, version]));
  const contentVersionMap = new Map(contentVersions.map((version) => [version.id, version]));
  for (const decision of decisions) {
    const fileVersion = decision.fileVersionId ? fileVersionMap.get(decision.fileVersionId) : null;
    const contentVersion = decision.contentVersionId ? contentVersionMap.get(decision.contentVersionId) : null;
    if (decision.fileVersionId && (!fileVersion || fileVersion.workspaceId !== workspaceId || fileVersion.projectRevision.workspaceId !== workspaceId || fileVersion.projectRevision.projectId !== decision.projectId)) {
      throw new ConflictException(`PROJECT_WORKSPACE_BINDING_INVALID:ReviewDecision:${decision.id}`);
    }
    if (decision.contentVersionId && (!contentVersion || contentVersion.variant.workspaceId !== workspaceId || contentVersion.variant.projectId !== decision.projectId)) {
      throw new ConflictException(`PROJECT_WORKSPACE_BINDING_INVALID:ReviewDecision:${decision.id}`);
    }
  }
}

function contentPhase(fallback: ContentWorkspace['phase'], channelPosts: ContentWorkspace['channelPosts']): ContentWorkspace['phase'] {
  if (fallback === 'archived') return fallback;
  if (channelPosts.some((post) => post.state === 'publishing')) return 'publishing';
  if (channelPosts.length && channelPosts.every((post) => post.state === 'published')) return 'published';
  return fallback;
}

export function projectWorkspaceNextActions(_workspaceId: string, contentId: string, phase: ContentWorkspace['phase'], activeTaskId: string | null): ContentWorkspace['nextActions'] {
  if (activeTaskId) return [{ id: 'view_active_task', label: 'View active production', href: `/projects?projectId=${encodeURIComponent(contentId)}`, enabled: true }];
  if (phase === 'brief_pending') return [{ id: 'confirm_brief', label: 'Clarify and confirm Brief', href: `/projects?projectId=${encodeURIComponent(contentId)}`, enabled: true }];
  if (phase === 'planning') return [{ id: 'prepare_production', label: 'Choose production plan', href: `/projects?projectId=${encodeURIComponent(contentId)}`, enabled: true }];
  if (phase === 'producing') return [{ id: 'view_production', label: 'View production progress', href: `/projects?projectId=${encodeURIComponent(contentId)}`, enabled: true }];
  if (phase === 'reviewing') return [{ id: 'review_output', label: 'Review exact output version', href: `/projects?projectId=${encodeURIComponent(contentId)}`, enabled: true }];
  if (phase === 'release_preparation') return [{ id: 'prepare_release', label: 'Configure release channels', href: `/publishing?workId=${encodeURIComponent(contentId)}`, enabled: true }];
  if (phase === 'publishing') return [{ id: 'view_publishing', label: 'View channel progress', href: `/publishing?workId=${encodeURIComponent(contentId)}`, enabled: true }];
  if (phase === 'published') return [{ id: 'view_metrics', label: 'View publication metrics', href: `/analytics?workId=${encodeURIComponent(contentId)}`, enabled: true }];
  return [{ id: 'view_archived_content', label: 'View archived content', href: `/projects?projectId=${encodeURIComponent(contentId)}`, enabled: true }];
}

function uniqueBlockers(blockers: ContentWorkspace['blockers']) {
  const keys = new Set<string>();
  return blockers.filter((item) => {
    const key = `${item.code}:${item.message}:${item.field ?? ''}`;
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  }).slice(0, 100);
}

function validDigest(value: string | null): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
