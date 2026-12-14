import {requireExecutionGrant} from '../creator-projects/creator-execution-policy.js';
import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import type { PrismaService } from '../prisma.service.js';

export const taskLeaseMs = () => Math.max(5000, Number(process.env.MAXSOCIAL_TASK_LEASE_MS) || 90000);

export async function expireTaskLeases(prisma: PrismaService, workspaceId: string) {
  const candidates = await prisma.agentTask.findMany({ where: { workspaceId, status: { in: ['running', 'claimed', 'cancel_requested'] }, OR: [{ leaseExpiresAt: { lt: new Date() } }, { leaseExpiresAt: null }] }, select: { id: true }, take: 100 });
  for (const candidate of candidates) await prisma.$transaction(async (tx) => {
    const lock = await tx.agentTask.updateMany({ where: { id: candidate.id, workspaceId, status: { in: ['running', 'claimed', 'cancel_requested'] }, OR: [{ leaseExpiresAt: { lt: new Date() } }, { leaseExpiresAt: null }] }, data: { updatedAt: new Date() } });
    if (!lock.count) return;
    const task = await tx.agentTask.findUniqueOrThrow({ where: { id: candidate.id } });
    const status = task.cancelRequestedAt ? 'cancelled' : 'interrupted';
    await tx.agentTask.update({ where: { id: task.id }, data: { status, failureCode: task.cancelRequestedAt ? 'cancelled' : 'lease_expired', failureReason: task.cancelRequestedAt ? 'Cancellation fenced after lease expiry.' : 'Task lease expired. Execution will not be replayed automatically.', completedAt: new Date() } });
    await tx.agentRun.updateMany({ where: { taskId: task.id, workspaceId, status: 'running' }, data: { status: status === 'cancelled' ? 'cancelled' : 'interrupted', completedAt: new Date(), failureReason: 'Lease expired.' } });
    await tx.agentEvent.create({ data: { workspaceId, taskId: task.id, runId: task.activeRunId, level: 'warning', message: `Task ${status}: lease expired; artifacts retained.` } });
    await tx.auditEvent.create({ data: { workspaceId, action: 'agent_task.lease_expired', entityType: 'AgentTask', entityId: task.id, metadata: { runId: task.activeRunId, status, artifactsRetained: true } } });
    await tx.notification.create({ data: { workspaceId, type: `agent_task.${status}`, title: 'Runtime task lease expired', body: `Task ${task.id}: ${status}. Existing artifacts were retained; no automatic execution replay.`, entityType: 'AgentTask', entityId: task.id } });
  });
}

export async function fenceTaskRun(tx: Prisma.TransactionClient, taskId: string, runtimeId: string, runId?: string, allowCancel = false): Promise<Prisma.AgentTaskGetPayload<Record<string, never>>> {
  const lock = await tx.agentTask.updateMany({ where: { id: taskId, runtimeId }, data: { updatedAt: new Date() } });
  if (!lock.count) throw new ConflictException('Task ownership changed.');
  const task = await tx.agentTask.findUniqueOrThrow({ where: { id: taskId } });
  if(task.capabilityGrantId && !allowCancel) await requireExecutionGrant(tx,task.capabilityGrantId,task.workspaceId,task.projectId!,runtimeId);
  if (task.activeRunId && (task.activeRunId !== runId || !task.leaseExpiresAt || task.leaseExpiresAt.getTime() <= Date.now() || !['running', ...(allowCancel ? ['cancel_requested'] : [])].includes(task.status))) throw new ConflictException('Task lease/run is no longer active.');
  return task;
}

export function stableRequestDigest(value: unknown): string {
  const sorted = (item: unknown): unknown => Array.isArray(item) ? item.map(sorted) : item && typeof item === 'object'
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, sorted(entry)])) : item;
  return createHash('sha256').update(JSON.stringify(sorted(value))).digest('hex');
}
