import type { Prisma } from '@maxsocial/db';

type Message = { id: string; role: string; metadata: Prisma.JsonValue };
export type VoiceReviewStatus = 'pending' | 'approved' | 'changes_requested' | 'superseded';

// Input uses the same newest-first, branch-scoped order as the conversation feed.
export function conversationVoiceReviews(messages: Message[], sampleVersionId: unknown) {
  const states = new Map<string, VoiceReviewStatus>();
  for (const [index, message] of messages.entries()) {
    const metadata = message.metadata as { automated?: boolean; voicePreview?: { versionId: string; sampleVersionId?: string };
      replyToMessageId?: string; voiceReview?: { versionId?: string; decision?: string } } | null;
    const preview = message.role === 'assistant' ? metadata?.voicePreview : undefined;
    if (preview) {
      const newerVoice = messages.slice(0, index).some(item =>
        item.role === 'assistant' && Boolean((item.metadata as { voicePreview?: unknown } | null)?.voicePreview));
      const isModificationFeedback = (item: Message) => {
        const itemMetadata = item.metadata as { automated?: boolean; voiceReview?: { versionId?: string } } | null;
        return item.role === 'user' && !itemMetadata?.automated && itemMetadata?.voiceReview?.versionId === preview.versionId;
      };
      const newerFeedback = messages.slice(0, index).some(isModificationFeedback);
      const requestIndex = messages.findIndex(item => item.id === metadata?.replyToMessageId);
      const feedbackDuringGeneration = requestIndex > index && messages.slice(index + 1, requestIndex).some(isModificationFeedback);
      states.set(message.id, newerVoice || preview.sampleVersionId !== sampleVersionId ? 'superseded'
        : newerFeedback || feedbackDuringGeneration ? 'changes_requested'
          : metadata?.voiceReview?.decision === 'approved' ? 'approved' : 'pending');
    }
  }
  return states;
}
