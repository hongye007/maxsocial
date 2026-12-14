export type ConversationExecutionAction = 'narration' | 'review_narration' | 'align_video' | 'review_video' | 'prepare_release' | 'review_release' | 'production';

type Plan = { library?: {templateId:string}; title: string; summary: string; steps: Array<{ title: string; details: string }>; deliverables?: string[] };
type Narration = { importKind?: string; reviewStatus?: string };

export function isConversationPlanConfirmed(briefConfirmed: boolean, proposal?: { applied?: boolean }) {
  return briefConfirmed && (!proposal || proposal.applied === true);
}

export function isContinuationRequest(content: string) {
  const normalized = content.trim().toLowerCase().replace(/[\s，,。.!！]+/gu, '');
  return /^(?:(?:可以了|好的|好|可以))?(?:继续(?:推进|执行)?|直接开始|开始执行|按计划继续)(?:吧)?$/u.test(normalized)
    || /^(?:goahead|continue|proceed)$/u.test(normalized);
}

const videoDeliverable = /视频|成片|短片|影片|video|film|reel/iu;
const narrationDeliverable = /配音|旁白|口播|画外音|音频|narration|voice-?over|audio/iu;

// A video delivers its narration inside production, which writes the voice and the caption timings together. Only a plan
// whose own deliverable is narration keeps the separate voice step; a passing mention of 配音 in a video plan must not.
function needsSeparateNarration(plan: Plan, videoDraft: boolean) {
  if (videoDraft) return false;
  const deliverables = plan.deliverables ?? [];
  if (deliverables.some(item => videoDeliverable.test(item))) return false;
  if (deliverables.some(item => narrationDeliverable.test(item))) return true;
  if (deliverables.length > 0) return false;
  return /配音|narration|voice/iu.test([plan.title, plan.summary,
    ...plan.steps.map(step => `${step.title} ${step.details}`)].join(' '));
}

// Reuse the current deliverable instead of generating another paid narration on every continuation.
export function conversationExecutionAction(plan: Plan, narrations: Narration[], alignedVideoCurrent = false, videoApproved = false,
  releaseCurrent = false, videoDraft = false): ConversationExecutionAction {
  if (releaseCurrent && videoApproved) return 'review_release';
  if (alignedVideoCurrent && videoApproved) return 'prepare_release';
  if (alignedVideoCurrent) return 'review_video';
  if (plan.library) return 'production';
  if (!needsSeparateNarration(plan, videoDraft)) return 'production';
  const full = narrations.filter(item => item.importKind === 'narration_full' && item.reviewStatus !== 'superseded').at(-1);
  if (!full || full.reviewStatus === 'changes_requested') return 'narration';
  return full.reviewStatus === 'approved' ? 'align_video' : 'review_narration';
}
