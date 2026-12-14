export type ConversationTimelineCard = 'alignment' | 'release';

export type ConversationTimelineMessage = {
  id: string;
  role: string;
  content: string;
  createdAt: string;
  taskId: string | null;
  automated: boolean;
  timelineCard?: ConversationTimelineCard;
};

export type ConversationTimelineMarker = {
  alignment?: { taskId: string; createdAt: string } | null;
  release?: { packageId: string; createdAt: string } | null;
};

const redundantReleaseNoticePattern = /^(?:已为\s+.+\s+生成发布包和\s+\d+\s+个待确认任务。|Created a release package with \d+ held tasks)/i;

/**
 * Keeps workflow cards in the same chronological stream as conversation messages.
 * Cards are synthetic system messages so a later user message cannot render above
 * an older alignment or release card that lives outside the message list.
 */
export function buildConversationTimeline<T extends ConversationTimelineMessage>(
  messages: T[],
  markers: ConversationTimelineMarker,
) : T[] {
  const cards: T[] = [];
  let releaseTimestamp = markers.release?.createdAt ?? '';
  const filteredMessages = markers.release
    ? messages.filter((message) => {
        const isRedundantRelease = message.role === 'assistant' && redundantReleaseNoticePattern.test(message.content.trim());
        if (isRedundantRelease && Date.parse(message.createdAt) > Date.parse(releaseTimestamp)) {
          releaseTimestamp = message.createdAt;
        }
        return !isRedundantRelease;
      })
    : messages;

  if (markers.alignment) {
    cards.push({
      id: `conversation-alignment:${markers.alignment.taskId}`,
      role: 'system',
      content: '',
      createdAt: markers.alignment.createdAt,
      taskId: markers.alignment.taskId,
      automated: true,
      timelineCard: 'alignment',
    } as T);
  }
  if (markers.release) {
    cards.push({
      id: `conversation-release:${markers.release.packageId}`,
      role: 'system',
      content: '',
      createdAt: releaseTimestamp || markers.release.createdAt,
      taskId: null,
      automated: true,
      timelineCard: 'release',
    } as T);
  }

  return [...filteredMessages, ...cards]
    .map((message, order) => ({ message, order }))
    .sort((left, right) => Date.parse(left.message.createdAt) - Date.parse(right.message.createdAt) || left.order - right.order)
    .map(({ message }) => message);
}
