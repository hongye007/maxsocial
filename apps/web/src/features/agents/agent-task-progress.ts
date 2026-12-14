import type { AgentTaskDiagnosticsRecord } from '../../lib/api/client';

export type TaskProgressEvent = Pick<AgentTaskDiagnosticsRecord['timeline'][number], 'id' | 'metadata' | 'createdAt'>;

export type ChatProgressItem = {
  id: string;
  category: 'commentary' | 'plan' | 'tool';
  kind: string;
  status: 'running' | 'completed' | 'failed';
  label: string;
  detail: string | null;
  durationMs: number | null;
  createdAt: string;
};

export function buildChatProgressTimeline(
  timeline: TaskProgressEvent[]
): ChatProgressItem[] {
  const items: ChatProgressItem[] = [];
  const stepIndexes = new Map<string, number>();

  for (const event of timeline) {
    const metadata = event.metadata;
    if (!metadata?.progress || !metadata.label) {
      continue;
    }

    const item: ChatProgressItem = {
      id: metadata.itemId ?? event.id,
      category: metadata.category,
      kind: metadata.kind,
      status: metadata.status,
      label: metadata.label,
      detail: metadata.detail,
      durationMs: metadata.durationMs,
      createdAt: event.createdAt
    };
    if (item.category !== 'commentary' && metadata.itemId) {
      const key = item.category + ':' + metadata.itemId;
      const existingIndex = stepIndexes.get(key);
      if (existingIndex !== undefined) {
        if (item.status === 'running' && existingIndex < items.length - 1) {
          items.splice(existingIndex, 1);
          stepIndexes.clear();
          items.forEach((entry, idx) => {
            if (entry.category !== 'commentary') stepIndexes.set(entry.category + ':' + entry.id, idx);
          });
          stepIndexes.set(key, items.length);
          items.push(item);
        } else {
          items[existingIndex] = item;
        }
        continue;
      }
      stepIndexes.set(key, items.length);
    }
    items.push(item);
  }

  const keptDetails = new Set(items.filter((entry) => entry.category !== 'plan').slice(-20));
  return items.filter((entry) => entry.category === 'plan' || keptDetails.has(entry));
}
