export function productionQueueState(input: { taskStatus?: string; runtimeReady: boolean; released: boolean; packageReady: boolean; finalPending: boolean; reviewRequired?: boolean; confirmed: boolean }) {
  if (['running', 'claimed', 'cancel_requested'].includes(input.taskStatus ?? '')) return 'running';
  if (input.taskStatus === 'pending') return input.runtimeReady ? 'waiting' : 'blocked';
  if (['failed', 'interrupted', 'cancelled'].includes(input.taskStatus ?? '')) return 'blocked';
  if (input.released) return 'completed';
  if (input.finalPending || input.reviewRequired) return 'review_ready';
  if (input.packageReady) return 'publish_ready';
  if (input.taskStatus === 'completed') return 'review_ready';
  return input.confirmed ? 'waiting' : 'blocked';
}
