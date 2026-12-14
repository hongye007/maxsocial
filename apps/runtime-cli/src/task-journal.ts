import { open, mkdir, readFile, rename, readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { resolveArtifactDir } from './config.js';
import type { AgentTask, AgentRun } from './runtime-client.js';
import type { RuntimeExecutionResult } from './mock-executor.js';

export type TaskJournal = { version: 1; runtimeId: string; task: AgentTask; run: AgentRun;
  phase: 'executing' | 'computed' | 'done' | 'blocked' | 'failed'; execution?: RuntimeExecutionResult;
  sourceTaskId?: string; sourceRunId?: string; uploaded?: Record<string, string>; error?: string };
const journalPath = (taskId: string) => join(resolveArtifactDir(), taskId, 'recovery.json');
export async function saveJournal(journal: TaskJournal) {
  const path = journalPath(journal.task.id);
  await mkdir(join(resolveArtifactDir(), journal.task.id), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  const file = await open(temporary, 'wx', 0o600);
  try { await file.writeFile(JSON.stringify(journal)); await file.sync(); } finally { await file.close(); }
  await rename(temporary, path);
}
export async function readJournal(taskId: string): Promise<TaskJournal | null> {
  try { const journal = JSON.parse(await readFile(journalPath(taskId), 'utf8')); return journal.version === 1 ? journal : null; } catch { return null; }
}
export async function recoveryJournals(runtimeId: string, workspaceId: string) {
  const entries = await readdir(resolveArtifactDir(), { withFileTypes: true }).catch(() => []);
  const journals = await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => readJournal(entry.name)));
  return journals.filter((journal): journal is TaskJournal => Boolean(journal && journal.runtimeId === runtimeId && journal.task.workspaceId === workspaceId && journal.phase === 'computed' && journal.execution));
}

export async function acquireRuntimeLock(runtimeId: string): Promise<(() => Promise<void>) | null> {
  const root = resolveArtifactDir(); await mkdir(root, { recursive: true, mode: 0o700 });
  const path = join(root, `.runtime-${runtimeId.replace(/[^a-zA-Z0-9_-]/g, '_')}.lock`);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const lock = await open(path, 'wx', 0o600); await lock.writeFile(JSON.stringify({ pid: process.pid }));
      return async () => { await lock.close(); await unlink(path).catch(() => undefined); };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        const owner = JSON.parse(await readFile(path, 'utf8'));
        try { process.kill(owner.pid, 0); return null; } catch (failure) { if ((failure as NodeJS.ErrnoException).code !== 'ESRCH') return null; }
      } catch {
        const info = await stat(path).catch(() => null);
        if (info && Date.now() - info.mtimeMs < 2000) return null;
      }
      await unlink(path).catch(() => undefined);
    }
  }
  return null;
}
