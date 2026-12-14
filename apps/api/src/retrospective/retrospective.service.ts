import { readFile } from 'node:fs/promises';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import {
  retrospectiveProposalSchema,
  type ActiveEvolutionRulePromptItem,
  type ProjectRetrospectiveRecord,
  type RetrospectiveProposal,
  type RetrospectiveTrigger,
  type UpdateEvolutionRuleInput,
  type WorkspaceEvolutionRuleRecord
} from '@maxsocial/shared';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { analyzeRetrospectiveDeterministic } from './retrospective-analyzer.js';

const MANAGE_ROLES = ['owner', 'admin', 'editor', 'operator'] as const;

function toRetrospectiveRecord(row: {
  id: string;
  workspaceId: string;
  projectId: string;
  taskId: string | null;
  trigger: string;
  status: string;
  verdict: string;
  summary: string;
  dimensions: Prisma.JsonValue;
  proposals: Prisma.JsonValue;
  evidenceSnapshot: Prisma.JsonValue;
  analyzerMode: string;
  createdAt: Date;
}): ProjectRetrospectiveRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    taskId: row.taskId,
    trigger: row.trigger as RetrospectiveTrigger,
    status: row.status === 'failed' ? 'failed' : 'completed',
    verdict: (row.verdict === 'optimal' || row.verdict === 'blocked' ? row.verdict : 'improvable'),
    summary: row.summary,
    dimensions: row.dimensions as ProjectRetrospectiveRecord['dimensions'],
    proposals: Array.isArray(row.proposals) ? (row.proposals as RetrospectiveProposal[]) : [],
    evidenceSnapshot: (row.evidenceSnapshot ?? {}) as ProjectRetrospectiveRecord['evidenceSnapshot'],
    analyzerMode: row.analyzerMode === 'rules_plus_llm' ? 'rules_plus_llm' : 'rules_only',
    createdAt: row.createdAt.toISOString()
  };
}

function toRuleRecord(row: {
  id: string;
  workspaceId: string;
  sourceRetrospectiveId: string | null;
  sourceProposalId: string | null;
  category: string;
  scope: string;
  title: string;
  instruction: string;
  status: string;
  appliedCount: number;
  adoptedByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}): WorkspaceEvolutionRuleRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    sourceRetrospectiveId: row.sourceRetrospectiveId,
    sourceProposalId: row.sourceProposalId,
    category: row.category as WorkspaceEvolutionRuleRecord['category'],
    scope: row.scope,
    title: row.title,
    instruction: row.instruction,
    status: row.status as WorkspaceEvolutionRuleRecord['status'],
    appliedCount: row.appliedCount,
    adoptedByUserId: row.adoptedByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

async function readManagedTextSafe(workspaceId: string, artifactId: string, maxChars = 12_000): Promise<string | null> {
  try {
    const raw = await readFile(managedArtifactPath(workspaceId, artifactId), 'utf8');
    return raw.length > maxChars ? raw.slice(0, maxChars) : raw;
  } catch {
    return null;
  }
}

@Injectable()
export class RetrospectiveService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService
  ) {}

  async listForProject(userId: string, workspaceId: string, projectId: string): Promise<ProjectRetrospectiveRecord[]> {
    await this.access.requireMembership(userId, workspaceId);
    const rows = await this.db.projectRetrospective.findMany({
      where: { workspaceId, projectId },
      orderBy: { createdAt: 'desc' },
      take: 15
    });
    return rows.map(toRetrospectiveRecord);
  }

  async runManual(userId: string, workspaceId: string, projectId: string): Promise<ProjectRetrospectiveRecord> {
    await this.access.requireRole(userId, workspaceId, [...MANAGE_ROLES]);
    return this.runForProjectOrTask(workspaceId, projectId, { trigger: 'manual', force: true });
  }

  async runForProjectOrTask(
    workspaceId: string,
    projectId: string,
    options: {
      taskId?: string | null;
      trigger: RetrospectiveTrigger;
      reviewAction?: string | null;
      reviewReason?: string | null;
      force?: boolean;
    }
  ): Promise<ProjectRetrospectiveRecord> {
    const project = await this.db.contentProject.findFirst({
      where: { id: projectId, workspaceId },
      select: { id: true, title: true }
    });
    if (!project) {
      throw new NotFoundException('Project not found.');
    }

    // Deduplicate automatic retrospectives for the same (taskId, trigger)
    if (!options.force && options.taskId) {
      const existing = await this.db.projectRetrospective.findFirst({
        where: { workspaceId, projectId, taskId: options.taskId, trigger: options.trigger },
        orderBy: { createdAt: 'desc' }
      });
      if (existing) return toRetrospectiveRecord(existing);
    }

    const task = options.taskId
      ? await this.db.agentTask.findFirst({
          where: { id: options.taskId, workspaceId },
          include: {
            artifacts: true,
            events: { orderBy: { createdAt: 'asc' }, take: 200 }
          }
        })
      : await this.db.agentTask.findFirst({
          where: { workspaceId, projectId, kind: { in: ['render', 'media_pipeline', 'voiceover'] } },
          orderBy: { createdAt: 'desc' },
          include: {
            artifacts: true,
            events: { orderBy: { createdAt: 'asc' }, take: 200 }
          }
        });

    const latestReview = await this.db.reviewDecision.findFirst({
      where: { workspaceId, projectId },
      orderBy: { createdAt: 'desc' }
    });

    // Extract artifacts metadata & text
    let scriptText: string | null = null;
    let videoDurationSec: number | null = null;
    let videoWidth: number | null = null;
    let videoHeight: number | null = null;
    let previewDurationSec: number | null = null;
    let qaVerdict: string | null = null;
    let qaIssues: string[] = [];

    const artifacts = task?.artifacts ?? [];
    for (const artifact of artifacts) {
      const prod = (artifact.metadata as { production?: Record<string, unknown> } | null)?.production;
      const role = typeof prod?.role === 'string' ? prod.role : '';
      if (role === 'script' && !scriptText) {
        scriptText = await readManagedTextSafe(workspaceId, artifact.id);
      } else if (role === 'final_video') {
        videoDurationSec = typeof prod?.duration === 'number' ? prod.duration : videoDurationSec;
        videoWidth = typeof prod?.width === 'number' ? prod.width : videoWidth;
        videoHeight = typeof prod?.height === 'number' ? prod.height : videoHeight;
      } else if (role === 'preview') {
        previewDurationSec = typeof prod?.duration === 'number' ? prod.duration : previewDurationSec;
      } else if (role === 'qa_report') {
        const qaRaw = await readManagedTextSafe(workspaceId, artifact.id, 30_000);
        if (qaRaw) {
          try {
            const parsed = JSON.parse(qaRaw) as Record<string, unknown>;
            if (typeof parsed.verdict === 'string') qaVerdict = parsed.verdict;
            if (typeof parsed.status === 'string' && !qaVerdict) qaVerdict = parsed.status;
            const rawIssues = Array.isArray(parsed.issues)
              ? parsed.issues
              : Array.isArray(parsed.warnings)
                ? parsed.warnings
                : [];
            qaIssues = rawIssues
              .map((item) =>
                typeof item === 'string'
                  ? item
                  : item && typeof item === 'object' && typeof (item as { message?: unknown }).message === 'string'
                    ? (item as { message: string }).message
                    : null
              )
              .filter((v): v is string => Boolean(v));
          } catch {
            // ignore non-JSON qa report
          }
        }
      }
    }

    // Fallback script from task input narration if script artifact wasn't uploaded (e.g. failed render)
    const taskInput = (task?.input && typeof task.input === 'object' ? task.input : {}) as Record<string, unknown>;
    if (!scriptText) {
      const remotionNarration = (taskInput.remotionProduction as { narration?: unknown } | undefined)?.narration;
      if (Array.isArray(remotionNarration)) {
        scriptText = remotionNarration.filter((s): s is string => typeof s === 'string').join('\n');
      }
    }

    const templateSlug =
      (taskInput.remotionProduction as { template?: { id?: string } } | undefined)?.template?.id ??
      (taskInput.creationTemplate as string | undefined) ??
      null;

    const taskDurationSec =
      task?.createdAt && task?.completedAt
        ? Math.max(0, (task.completedAt.getTime() - task.createdAt.getTime()) / 1000)
        : null;

    const retryWarningCount = (task?.events ?? []).filter(
      (evt) => evt.level === 'warning' || evt.level === 'error'
    ).length;

    const analysis = analyzeRetrospectiveDeterministic({
      projectTitle: project.title,
      trigger: options.trigger,
      templateSlug,
      taskId: task?.id ?? options.taskId ?? null,
      taskKind: task?.kind ?? null,
      taskStatus: task?.status ?? null,
      failureCode: task?.failureCode ?? null,
      failureReason: task?.failureReason ?? null,
      taskDurationSec,
      eventCount: task?.events.length ?? 0,
      retryWarningCount,
      scriptText,
      videoDurationSec,
      videoWidth,
      videoHeight,
      previewDurationSec,
      qaVerdict,
      qaIssues,
      reviewAction: options.reviewAction ?? latestReview?.action ?? null,
      reviewReason: options.reviewReason ?? latestReview?.reason ?? null
    });

    const created = await this.db.projectRetrospective.create({
      data: {
        workspaceId,
        projectId,
        taskId: task?.id ?? options.taskId ?? null,
        trigger: options.trigger,
        status: 'completed',
        verdict: analysis.verdict,
        summary: analysis.summary,
        dimensions: analysis.dimensions as unknown as Prisma.InputJsonValue,
        proposals: analysis.proposals as unknown as Prisma.InputJsonValue,
        evidenceSnapshot: analysis.evidenceSnapshot as unknown as Prisma.InputJsonValue,
        analyzerMode: analysis.analyzerMode
      }
    });

    return toRetrospectiveRecord(created);
  }

  /** Non-blocking fire-and-forget trigger for task completion/failure or review rejection. */
  scheduleAutomaticRetrospective(
    workspaceId: string,
    projectId: string | null | undefined,
    options: {
      taskId?: string | null;
      trigger: RetrospectiveTrigger;
      reviewAction?: string | null;
      reviewReason?: string | null;
    }
  ): void {
    if (!projectId) return;
    void this.runForProjectOrTask(workspaceId, projectId, options).catch((err) => {
      console.warn(
        `[retrospective] failed for project ${projectId} (${options.trigger}):`,
        err instanceof Error ? err.message : String(err)
      );
    });
  }

  async adoptProposal(
    userId: string,
    workspaceId: string,
    retrospectiveId: string,
    proposalId: string
  ): Promise<{ retrospective: ProjectRetrospectiveRecord; rule: WorkspaceEvolutionRuleRecord }> {
    await this.access.requireRole(userId, workspaceId, [...MANAGE_ROLES]);
    return this.db.$transaction(async (tx) => {
      const retro = await tx.projectRetrospective.findFirst({
        where: { id: retrospectiveId, workspaceId }
      });
      if (!retro) throw new NotFoundException('Retrospective not found.');

      const proposals = Array.isArray(retro.proposals)
        ? retro.proposals.map((p) => retrospectiveProposalSchema.parse(p))
        : [];
      const target = proposals.find((p) => p.id === proposalId);
      if (!target) throw new NotFoundException('Proposal not found.');

      // Idempotent if already adopted
      const existingRule = await tx.workspaceEvolutionRule.findFirst({
        where: { workspaceId, sourceRetrospectiveId: retro.id, sourceProposalId: proposalId }
      });
      const rule =
        existingRule ??
        (await tx.workspaceEvolutionRule.create({
          data: {
            workspaceId,
            sourceRetrospectiveId: retro.id,
            sourceProposalId: proposalId,
            category: target.category,
            scope: target.scope || 'all',
            title: target.title,
            instruction: target.ruleInstruction,
            status: 'active',
            adoptedByUserId: userId
          }
        }));

      const nextProposals = proposals.map((p) =>
        p.id === proposalId ? { ...p, decision: 'adopted' as const, adoptedRuleId: rule.id } : p
      );
      const updatedRetro = await tx.projectRetrospective.update({
        where: { id: retro.id },
        data: { proposals: nextProposals as unknown as Prisma.InputJsonValue }
      });

      if (!existingRule) {
        await tx.auditEvent.create({
          data: {
            workspaceId,
            actorUserId: userId,
            action: 'evolution_rule.adopted',
            entityType: 'WorkspaceEvolutionRule',
            entityId: rule.id,
            metadata: {
              retrospectiveId: retro.id,
              projectId: retro.projectId,
              proposalId,
              category: rule.category,
              scope: rule.scope
            }
          }
        });
      }

      return {
        retrospective: toRetrospectiveRecord(updatedRetro),
        rule: toRuleRecord(rule)
      };
    });
  }

  async dismissProposal(
    userId: string,
    workspaceId: string,
    retrospectiveId: string,
    proposalId: string
  ): Promise<ProjectRetrospectiveRecord> {
    await this.access.requireRole(userId, workspaceId, [...MANAGE_ROLES]);
    const retro = await this.db.projectRetrospective.findFirst({
      where: { id: retrospectiveId, workspaceId }
    });
    if (!retro) throw new NotFoundException('Retrospective not found.');

    const proposals = Array.isArray(retro.proposals)
      ? retro.proposals.map((p) => retrospectiveProposalSchema.parse(p))
      : [];
    const target = proposals.find((p) => p.id === proposalId);
    if (!target) throw new NotFoundException('Proposal not found.');

    const nextProposals = proposals.map((p) =>
      p.id === proposalId ? { ...p, decision: 'dismissed' as const } : p
    );
    const updated = await this.db.projectRetrospective.update({
      where: { id: retro.id },
      data: { proposals: nextProposals as unknown as Prisma.InputJsonValue }
    });

    await this.db.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'retrospective_proposal.dismissed',
        entityType: 'ProjectRetrospective',
        entityId: retro.id,
        metadata: { projectId: retro.projectId, proposalId }
      }
    });

    return toRetrospectiveRecord(updated);
  }

  async listRules(userId: string, workspaceId: string): Promise<WorkspaceEvolutionRuleRecord[]> {
    await this.access.requireMembership(userId, workspaceId);
    const rows = await this.db.workspaceEvolutionRule.findMany({
      where: { workspaceId },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      take: 100
    });
    return rows.map(toRuleRecord);
  }

  async updateRule(
    userId: string,
    workspaceId: string,
    ruleId: string,
    input: UpdateEvolutionRuleInput
  ): Promise<WorkspaceEvolutionRuleRecord> {
    await this.access.requireRole(userId, workspaceId, [...MANAGE_ROLES]);
    const existing = await this.db.workspaceEvolutionRule.findFirst({
      where: { id: ruleId, workspaceId }
    });
    if (!existing) throw new NotFoundException('Evolution rule not found.');

    const updated = await this.db.workspaceEvolutionRule.update({
      where: { id: ruleId },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.instruction !== undefined ? { instruction: input.instruction } : {}),
        ...(input.scope !== undefined ? { scope: input.scope } : {})
      }
    });

    await this.db.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'evolution_rule.updated',
        entityType: 'WorkspaceEvolutionRule',
        entityId: updated.id,
        metadata: {
          previousStatus: existing.status,
          nextStatus: updated.status
        }
      }
    });

    return toRuleRecord(updated);
  }

  /** Returns active workspace evolution rules for injecting into Project Copilot prompts and increments appliedCount. */
  async getActiveRulesForPrompt(
    workspaceId: string,
    templateSlug?: string | null
  ): Promise<ActiveEvolutionRulePromptItem[]> {
    const scopes = templateSlug ? ['all', templateSlug] : ['all'];
    const rules = await this.db.workspaceEvolutionRule.findMany({
      where: { workspaceId, status: 'active', scope: { in: scopes } },
      orderBy: [{ updatedAt: 'desc' }],
      take: 8
    });
    if (rules.length > 0) {
      await this.db.workspaceEvolutionRule
        .updateMany({
          where: { id: { in: rules.map((r) => r.id) } },
          data: { appliedCount: { increment: 1 } }
        })
        .catch(() => {});
    }
    return rules.map((r) => ({
      id: r.id,
      category: r.category as ActiveEvolutionRulePromptItem['category'],
      scope: r.scope,
      title: r.title,
      instruction: r.instruction
    }));
  }
}
