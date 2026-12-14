export type DecisionMessage = { id: string; role: string; createdAt: string; interaction?: boolean };
export type ConversationDecision = { key: string; title: string; detail?: string; messageId?: string; createdAt: string };

/** Only a response/artifact after the latest substantive user input may offer actions. */
export function currentConversationDecision(candidates: ConversationDecision[], messages: DecisionMessage[]) {
  const latestUser = messages.filter(message => message.role === 'user' && !message.interaction).at(-1);
  const latestInput = latestUser ? messages.indexOf(latestUser) : -1;
  const inputTime = latestInput < 0 ? -Infinity : Date.parse(messages[latestInput].createdAt);
  return candidates.filter(candidate => {
    if (candidate.messageId) {
      const index = messages.findIndex(message => message.id === candidate.messageId);
      return index >= 0 && index > latestInput;
    }
    return Number.isFinite(Date.parse(candidate.createdAt)) && Date.parse(candidate.createdAt) > inputTime;
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null;
}
