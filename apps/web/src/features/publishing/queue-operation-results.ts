type Result = { projectId?: string; sourceTaskId?: string };
type Row = { projectId: string; title: string; task: { id: string; lineage: Array<{ id: string }> } | null };

export function queueOperationTitle(rows: Row[], result: Result) {
  const row = rows.find((item) => (Boolean(result.projectId) && item.projectId === result.projectId) ||
    (Boolean(result.sourceTaskId) && (item.task?.id === result.sourceTaskId || item.task?.lineage.some((attempt) => attempt.id === result.sourceTaskId))));
  return row?.title ?? result.projectId ?? result.sourceTaskId ?? '';
}
