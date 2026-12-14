import { preparedProjectReportSchema } from '@maxsocial/shared';
import type { Prisma } from '@maxsocial/db';
import { preparationCheckLifetimeMs } from './prepared-project-gate.js';

export function queuePreparation(task?: { id: string; input: Prisma.JsonValue; result: Prisma.JsonValue | null; status: string; runtimeId: string | null; completedAt: Date | null; failureReason: string | null }, now = Date.now()) {
  const input = task?.input as Record<string, unknown> | undefined;
  const result = task?.result as Record<string, unknown> | undefined;
  const parsed = preparedProjectReportSchema.safeParse(result?.preparation);
  const state = !task ? 'unchecked' : ['pending', 'running', 'claimed', 'cancel_requested'].includes(task.status) ? 'checking' : task.status !== 'completed' || !parsed.success ? 'failed' : !task.completedAt || now - task.completedAt.getTime() > preparationCheckLifetimeMs ? 'stale' : parsed.data.ready ? 'ready' : 'blocked';
  return { state, checkTaskId: task?.id ?? null, directory: typeof input?.preparedProjectDirectory === 'string' ? input.preparedProjectDirectory : '', runtimeId: task?.runtimeId ?? null,
    completedAt: task?.completedAt ?? null, issueCount: parsed.success ? parsed.data.issues.length : 0, issues: parsed.success ? parsed.data.issues : [], failureReason: task?.failureReason ?? null };
}
