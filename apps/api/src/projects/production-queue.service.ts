import { workReviewSnapshot, packageSnapshotMatches } from '../publishing/work-review.js';
import { handoffItemsSchema } from '../publishing/manual-handoff.js';
import { ProjectService } from './project.service.js';
import { queuePreparation } from './queue-preparation.js';
import type { ProductionBatchSelectionInput, BatchPreparationChecksInput, QueueRecoveryInput } from '@maxsocial/shared';
import { requirePreparedProjectCheck } from './prepared-project-gate.js';
import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import { productionRecipes, isWorkReleaseComplete, requiredPublishPlatforms, type SaveProductionDefaultInput, type EnqueueProductionBatchInput } from '@maxsocial/shared';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { expireTaskLeases, stableRequestDigest } from '../local-runtime/task-leases.js';
import { assessProductionRuntimes } from './production-preflight.js';
import { LocalRuntimeService, readEffectiveRuntimeCapabilities } from '../local-runtime/local-runtime.service.js';
import { productionTaskInput } from './production-task-input.js';
import { productionQueueState } from './production-queue-state.js';
// Preserve actionable HTTP validation messages, never expose internal/database errors.
function operationMessage(error: unknown) {
  return error instanceof HttpException ? error.message : 'Operation could not be completed. Refresh the queue and retry.';
}
const operators = ['owner', 'admin', 'editor', 'operator'] as const;
const activeStates = ['pending', 'claimed', 'running', 'cancel_requested'] as const;

@Injectable()
export class ProductionQueueService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService, @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService, @Inject(ProjectService) private readonly projects: ProjectService, @Inject(LocalRuntimeService) private readonly runtime: LocalRuntimeService) {}

  async defaults(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    return this.db.productionDefault.findMany({ where: { workspaceId }, orderBy: { updatedAt: 'desc' } });
  }
  async saveDefault(userId: string, workspaceId: string, input: SaveProductionDefaultInput) {
    await this.access.requireRole(userId, workspaceId, [...operators]);
    return this.db.$transaction(async (tx) => {
      await tx.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
      if (input.seriesId && !await tx.contentSeries.findFirst({ where: { id: input.seriesId, workspaceId, status: 'active' } })) throw new NotFoundException('Active series not found.');
      const scopeKey = input.seriesId ? `series:${input.seriesId}` : 'workspace';
      const previous = await tx.productionDefault.findUnique({ where: { workspaceId_scopeKey: { workspaceId, scopeKey } } });
      if ((previous?.revision ?? 0) !== input.expectedRevision) throw new ConflictException('Defaults changed. Refresh before saving.');
      const data = { recipeId: input.recipeId, recipeVersion: input.recipeVersion, targetPlatforms: input.targetPlatforms };
      const saved = previous ? await tx.productionDefault.update({ where: { id: previous.id }, data: { ...data, revision: { increment: 1 } } })
        : await tx.productionDefault.create({ data: { workspaceId, scopeKey, seriesId: input.seriesId, ...data } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'production_default.saved', entityType: 'ProductionDefault', entityId: saved.id, metadata: { revision: saved.revision, scopeKey } } });
      return saved;
    });
  }
  async confirmTopic(userId: string, workspaceId: string, projectId: string) {
    await this.access.requireRole(userId, workspaceId, [...operators]);
    return this.db.$transaction(async (tx) => {
      const project = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, include: { topic: true } });
      if (!project || project.topic.status === 'archived' || !project.brief?.trim()) throw new BadRequestException('A non-archived work with a brief is required.');
      const changed = await tx.topic.updateMany({ where: { id: project.topicId, workspaceId, status: 'idea' }, data: { status: 'planning' } });
      if (changed.count) await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'topic.confirmed_for_production', entityType: 'Topic', entityId: project.topicId, metadata: { projectId } } });
      return { projectId, confirmed: true };
    });
  }
  async checkBatch(userId: string, workspaceId: string, input: BatchPreparationChecksInput) {
    await this.access.requireRole(userId, workspaceId, [...operators]);
    if (await this.db.contentProject.count({ where: { workspaceId, id: { in: input.items.map((item) => item.projectId) } } }) !== input.items.length) throw new NotFoundException('Work not found.');
    const results = [];
    for (const item of input.items) {
      try {
        if (!item.preparedProjectDirectory) throw new BadRequestException('Prepared directory is required.');
        const task = await this.projects.checkPreparedProject(userId, workspaceId, item.projectId, { preparedProjectDirectory: item.preparedProjectDirectory, requestKey: `${input.requestKey}:${item.projectId}` });
        results.push({ projectId: item.projectId, taskId: task.id, outcome: 'queued', message: null });
      } catch (error) { results.push({ projectId: item.projectId, taskId: null, outcome: 'blocked', message: operationMessage(error) }); }
    }
    return { results };
  }
  async recoverBatch(userId: string, workspaceId: string, input: QueueRecoveryInput) {
    await this.access.requireRole(userId, workspaceId, [...operators]);
    if (await this.db.agentTask.count({ where: { workspaceId, id: { in: input.taskIds }, projectId: { not: null }, kind: { in: ['render', 'voiceover', 'media_pipeline'] } } }) !== input.taskIds.length) throw new NotFoundException('Production task not found.');
    const results = [];
    for (const taskId of input.taskIds) {
      try {
        const task = input.action === 'cancel' ? await this.runtime.cancelTask(userId, workspaceId, taskId, { confirmation: 'CANCEL_AGENT_TASK', reason: input.reason }) : await this.runtime.retryTask(userId, workspaceId, taskId, { mode: input.action, reason: input.reason });
        results.push({ sourceTaskId: taskId, taskId: task.id, status: task.status, outcome: 'updated', message: null });
      } catch (error) { results.push({ sourceTaskId: taskId, taskId: null, status: null, outcome: 'blocked', message: operationMessage(error) }); }
    }
    return { results };
  }
  private async selectionPlan(tx: Prisma.TransactionClient, workspaceId: string, input: ProductionBatchSelectionInput) {
    const defaults = await tx.productionDefault.findFirst({ where: { id: input.defaultId, workspaceId } });
    if (!defaults || defaults.revision !== input.defaultRevision) throw new ConflictException('Refresh the production defaults before previewing.');
    if (defaults.seriesId && defaults.seriesId !== input.seriesId) throw new BadRequestException('Series defaults cannot be used outside their series.');
    if (input.seriesId && !await tx.contentSeries.findFirst({ where: { id: input.seriesId, workspaceId, status: 'active' } })) throw new NotFoundException('Active series not found.');
    const results = [];
    for (const item of input.items) {
      const project = await tx.contentProject.findFirst({ where: { workspaceId, id: item.projectId }, include: { topic: true, series: true, agentTasks: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] } } });
      if (!project) throw new NotFoundException('Work not found.');
      const tasks = project.agentTasks.filter((task) => ['render', 'voiceover', 'media_pipeline'].includes(task.kind));
      const check = project.agentTasks.find((task) => task.kind === 'prepared_project_check' && (task.input as Record<string, unknown>).preparedProjectDirectory === item.preparedProjectDirectory);
      const preparation = queuePreparation(check);
      let reason = project.headRevisionId ? 'creator_contract_requires_scoped_grant' : project.status === 'archived' ? 'archived' : project.topic.status !== 'planning' || !project.brief?.trim() ? 'unconfirmed' : (input.seriesId && project.seriesId !== input.seriesId) || (project.series && project.series.status !== 'active') ? 'series_mismatch' : tasks.length ? 'existing_production' : project.agentTasks.some((task) => task.kind === 'prepared_project_check' && activeStates.includes(task.status as typeof activeStates[number])) ? 'checking' : !item.preparedProjectDirectory ? 'directory_missing' : preparation.state !== 'ready' ? `preparation_${preparation.state}` : null;
      if (!reason && item.preflightTaskId && item.preflightTaskId !== check?.id) reason = 'preparation_stale';
      results.push({ projectId: project.id, title: project.title, preparedProjectDirectory: item.preparedProjectDirectory, preflightTaskId: check?.id ?? null, included: !reason, reason, taskId: tasks[0]?.id ?? null, preparation });
    }
    return { digest: stableRequestDigest({ input, results }), included: results.filter((item) => item.included), excluded: results.filter((item) => !item.included) };
  }
  async preview(userId: string, workspaceId: string, input: ProductionBatchSelectionInput) {
    await this.access.requireRole(userId, workspaceId, [...operators]);
    await expireTaskLeases(this.db, workspaceId);
    return this.db.$transaction((tx) => this.selectionPlan(tx, workspaceId, input));
  }
  async enqueue(userId: string, workspaceId: string, input: EnqueueProductionBatchInput) {
    await this.access.requireRole(userId, workspaceId, [...operators]);
    const digest = stableRequestDigest(input);
    return this.db.$transaction(async (tx) => {
      // Serialize batch intents, then lock work rows in a stable order shared with single starts.
      await tx.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
      const previous = await tx.productionBatch.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey: input.requestKey } }, include: { items: { orderBy: { position: 'asc' } } } });
      if (previous) { if (previous.requestDigest !== digest) throw new ConflictException('Batch request key reused with changed input.'); return previous; }
      if (input.seriesId && !await tx.contentSeries.findFirst({ where: { id: input.seriesId, workspaceId, status: 'active' } })) throw new NotFoundException('Active series not found.');
      const defaults = await tx.productionDefault.findFirst({ where: { id: input.defaultId, workspaceId } });
      if (!defaults || defaults.revision !== input.defaultRevision) throw new ConflictException('Refresh the production defaults before enqueueing.');
      if (defaults.seriesId && defaults.seriesId !== input.seriesId) throw new BadRequestException('Series defaults cannot be used outside their series.');
      const recipe = productionRecipes.find((entry) => entry.id === defaults.recipeId && entry.version === defaults.recipeVersion);
      if (!recipe) throw new BadRequestException('Unsupported production recipe.');
      for (const item of [...input.items].sort((a, b) => a.projectId.localeCompare(b.projectId))) {
        const locked = await tx.contentProject.updateMany({ where: { id: item.projectId, workspaceId, ...(input.eligibilityDigest ? {} : { status: { not: 'archived' } }) }, data: { updatedAt: new Date() } });
        if (!locked.count) throw new NotFoundException('Work not found or archived.');
      }
      const selection = input.eligibilityDigest ? await this.selectionPlan(tx, workspaceId, { seriesId: input.seriesId, defaultId: input.defaultId, defaultRevision: input.defaultRevision, items: input.items }) : null;
      if (selection && (selection.digest !== input.eligibilityDigest || !selection.included.length)) throw new ConflictException('Selection changed or no eligible work remains. Preview the selection again.');
      const items = selection ? input.items.filter((item) => selection.included.some((entry) => entry.projectId === item.projectId)) : input.items;
      const snapshot = { defaultId: defaults.id, revision: defaults.revision, recipe: { ...recipe }, targetPlatforms: defaults.targetPlatforms };
      const batch = await tx.productionBatch.create({ data: { workspaceId, seriesId: input.seriesId, requestKey: input.requestKey, requestDigest: digest, createdById: userId, defaultsSnapshot: snapshot as Prisma.InputJsonObject } });
      for (const [position, item] of items.entries()) {
        const project = await tx.contentProject.findUniqueOrThrow({ where: { id: item.projectId }, include: { topic: true, series: true } });
        if (project.headRevisionId) throw new ConflictException('Versioned projects require the scoped production plan and capability grant.');
        if (project.topic.status !== 'planning' || !project.brief?.trim()) throw new BadRequestException('Confirm every topic and work brief before batch production.');
        if ((input.seriesId && project.seriesId !== input.seriesId) || (project.series && project.series.status !== 'active')) throw new BadRequestException('Work must belong to the selected active series.');
        const existing = await tx.agentTask.findFirst({ where: { workspaceId, projectId: project.id, kind: { in: ['render', 'voiceover', 'media_pipeline', 'prepared_project_check'] }, status: { in: [...activeStates] } } });
        if (existing) throw new ConflictException(`Work ${project.id} already has an active task. Batch was not enqueued.`);
        const preparation = await requirePreparedProjectCheck(tx, workspaceId, project.id, item.preparedProjectDirectory, item.preflightTaskId);
        const platforms = project.topic.targetPlatforms.length ? project.topic.targetPlatforms : defaults.targetPlatforms;
        if (!project.topic.targetPlatforms.length) await tx.topic.update({ where: { id: project.topicId }, data: { targetPlatforms: platforms } });
        const request = { workspaceId, projectId: project.id, kind: 'render' as const, script: project.brief, output: 'video' as const,
          recipe: { id: 'github-trending-video' as const, version: '1.0.0' as const, preparedProjectDirectory: item.preparedProjectDirectory } };
        const taskInput = { preparation, ...productionTaskInput(project, request, stableRequestDigest(request)), batchProduction: { batchId: batch.id, position, ...snapshot, targetPlatforms: platforms } };
        const task = await tx.agentTask.create({ data: { workspaceId, projectId: project.id, kind: 'render', input: taskInput as Prisma.InputJsonObject } });
        await tx.productionBatchItem.create({ data: { batchId: batch.id, projectId: project.id, taskId: task.id, position, inputSnapshot: taskInput as Prisma.InputJsonObject } });
        await tx.contentProject.update({ where: { id: project.id }, data: { currentStage: 'preview' } });
        await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'content_project.media_task_created', entityType: 'ContentProject', entityId: project.id, metadata: { batchId: batch.id, taskId: task.id, recipeVersion: recipe.version } } });
      }
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'production_batch.enqueued', entityType: 'ProductionBatch', entityId: batch.id, metadata: { itemCount: items.length, excluded: selection?.excluded.map((item) => ({ projectId: item.projectId, reason: item.reason })) ?? [], defaultId: defaults.id, revision: defaults.revision, externalPublishing: false } } });
      await tx.notification.create({ data: { workspaceId, type: 'production_batch.enqueued', title: 'Production batch queued', body: `${items.length} works queued; review and publishing remain explicit.`, entityType: 'ProductionBatch', entityId: batch.id } });
      return tx.productionBatch.findUniqueOrThrow({ where: { id: batch.id }, include: { items: { orderBy: { position: 'asc' } } } });
    }, { timeout: 20000 });
  }
  async queue(userId: string, workspaceId: string) {
    const membership = await this.access.requireMembership(userId, workspaceId);
    await expireTaskLeases(this.db, workspaceId);
    const [projects, runtimes, defaults, batches] = await Promise.all([
      this.db.contentProject.findMany({ where: { workspaceId, status: { not: 'archived' } }, include: { topic: true, series: true, assets: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }, variants: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }, agentTasks: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }, publishPackages: { orderBy: { createdAt: 'desc' }, include: { jobs: { include: { channel: true } } } }, productionBatchItems: { include: { batch: true } } }, orderBy: [{ plannedFor: 'asc' }, { createdAt: 'asc' }], take: 200 }),
      this.db.agentRuntime.findMany({ where: { workspaceId } }), this.db.productionDefault.findMany({ where: { workspaceId } }),
      this.db.productionBatch.findMany({ where: { workspaceId }, include: { items: true }, orderBy: { createdAt: 'desc' }, take: 50 })
    ]);
    const readiness = assessProductionRuntimes(runtimes.filter((runtime) => readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('recipe_github_trending_v1')), 'render');
    const describe = (project: typeof projects[number], rootTaskId?: string) => {
      const tasks = rootTaskId ? project.agentTasks.filter((entry) => entry.id === rootTaskId || entry.rootTaskId === rootTaskId) : project.agentTasks;
      const task = tasks.find((candidate) => !tasks.some((entry) => entry.retryOfTaskId === candidate.id) && ['render', 'voiceover', 'media_pipeline'].includes(candidate.kind)) ?? null;
      const currentAssets = task ? project.assets.filter((asset) => asset.agentTaskId === task.id) : project.assets;
      // An older ready package must not hide a new attempt's review gate.
      const packet = project.publishPackages.find((entry) => entry.status !== 'archived' && (!task || (Array.isArray(entry.packageItems) && entry.packageItems.some((item) => {
        const media = item && typeof item === 'object' && !Array.isArray(item) ? item.media : null;
        return Array.isArray(media) && media.some((file) => file && typeof file === 'object' && !Array.isArray(file) && currentAssets.some((asset) => asset.id === file.assetId));
      }))));
      const released = !!packet && isWorkReleaseComplete(packet.jobs, requiredPublishPlatforms(packet.packageItems, project.topic.targetPlatforms));
      const review = workReviewSnapshot({ ...project, agentTasks: tasks });
      const packageItems = packet ? handoffItemsSchema.safeParse(packet.packageItems) : null;
      const packageCurrent = packageItems?.success && packageSnapshotMatches(packageItems.data, review);
      const state = productionQueueState({ taskStatus: task?.status, runtimeReady: readiness.ready, released, packageReady: packet?.status === 'ready' && Boolean(packageCurrent), finalPending: currentAssets.some((asset) => asset.role === 'final_video' && asset.reviewStatus === 'pending'), reviewRequired: Boolean(review.final && (!review.ready || !packageCurrent)), confirmed: project.topic.status === 'planning' });
      const preparation = queuePreparation(project.agentTasks.find((entry) => entry.kind === 'prepared_project_check'));
      const batchItem = project.productionBatchItems.find((entry) => entry.taskId === (task?.rootTaskId ?? task?.id));
      return { preparation, nextAction: task && ['failed', 'interrupted', 'cancelled'].includes(task.status) ? 'recover' : state === 'review_ready' ? 'review' : state === 'publish_ready' ? 'publish' : !task ? preparation.state === 'ready' ? 'enqueue' : 'check' : 'monitor', feedback: project.stageMetadata && typeof project.stageMetadata === 'object' && !Array.isArray(project.stageMetadata) ? project.stageMetadata.feedback ?? null : null, projectId: project.id, title: project.title, brief: project.brief, seriesId: project.seriesId, seriesName: project.series?.name, topicConfirmed: project.topic.status === 'planning', targetPlatforms: project.topic.targetPlatforms, state,
        blockers: state === 'blocked' ? [task?.status === 'pending' ? 'runtime_unavailable' : task?.failureCode ?? task?.status ?? 'topic_unconfirmed'] : [],
        task: task ? { id: task.id, status: task.status, rootTaskId: task.rootTaskId ?? task.id, retryOfTaskId: task.retryOfTaskId, attempt: task.attempt, leaseExpiresAt: task.leaseExpiresAt, failureReason: task.failureReason, preparedProjectDirectory: ((task.input as Record<string, unknown>).recipe as Record<string, unknown> | undefined)?.preparedProjectDirectory, lineage: tasks.filter((entry) => entry.id === (task.rootTaskId ?? task.id) || entry.rootTaskId === (task.rootTaskId ?? task.id)).map((entry) => ({ id: entry.id, retryOfTaskId: entry.retryOfTaskId, status: entry.status, attempt: entry.attempt })), recipe: (task.input as Record<string, unknown>).recipe } : null,
        batchId: batchItem?.batchId ?? null, batchPosition: batchItem?.position ?? null, packageId: packet?.id ?? null,
        defaultId: defaults.find((entry) => entry.seriesId === project.seriesId && entry.seriesId !== null)?.id ?? defaults.find((entry) => entry.scopeKey === 'workspace')?.id ?? null };
    };
    const rows = projects.map((project) => describe(project));
    const batchSummaries = batches.map((batch) => {
      const states = batch.items.map((item) => { const project = projects.find((entry) => entry.id === item.projectId); return project ? describe(project, item.taskId).state : 'blocked'; });
      return { id: batch.id, seriesId: batch.seriesId, createdAt: batch.createdAt, itemCount: batch.items.length, completed: states.length > 0 && states.every((state) => state === 'completed'), counts: Object.fromEntries(['waiting', 'running', 'blocked', 'review_ready', 'publish_ready', 'completed'].map((state) => [state, states.filter((entry) => entry === state).length])) };
    });
    return { canManage: operators.includes(membership.role as typeof operators[number]), rows, defaults, batches: batchSummaries, runtimeReadiness: readiness,
      counts: Object.fromEntries(['waiting', 'running', 'blocked', 'review_ready', 'publish_ready', 'completed'].map((state) => [state, rows.filter((row) => row.state === state).length])), limit: 200 };
  }
}
