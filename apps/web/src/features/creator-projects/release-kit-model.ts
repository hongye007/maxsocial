export type ReleaseKitItem = {
  platform: string;
  title: string;
  body: string;
};

const platformLabels: Record<string, { zh: string; en: string }> = {
  youtube: { zh: 'YouTube', en: 'YouTube' },
  tiktok: { zh: 'TikTok', en: 'TikTok' },
  xiaohongshu: { zh: '小红书', en: 'Xiaohongshu' },
  douyin: { zh: '抖音', en: 'Douyin' },
  bilibili: { zh: 'B 站', en: 'Bilibili' },
  wechat_official: { zh: '微信公众号', en: 'WeChat Official' },
  wechat_channels: { zh: '视频号', en: 'WeChat Channels' },
  facebook: { zh: 'Facebook', en: 'Facebook' },
  instagram: { zh: 'Instagram', en: 'Instagram' },
  x: { zh: 'X', en: 'X' },
  telegram: { zh: 'Telegram', en: 'Telegram' },
};

export function releasePlatformLabel(platform: string, zh: boolean) {
  const entry = platformLabels[platform.toLowerCase()];
  return entry ? (zh ? entry.zh : entry.en) : platform;
}

const platformSpecHints: Record<string, { zh: string; en: string }> = {
  xiaohongshu: { zh: '标题 ≤20 字 · 清单种草体', en: 'Short title · checklist style' },
  douyin: { zh: '短句强钩子 · 快节奏互动', en: 'Punchy hook · fast pacing' },
  tiktok: { zh: '短句强钩子 · 精简标签', en: 'Short hook · concise tags' },
  youtube: { zh: '搜索友好标题 · 分点看点简介', en: 'Searchable title · structured description' },
  bilibili: { zh: '信息密度标题 · 要点与三连引导', en: 'Info-rich title · bullet summary' },
  x: { zh: '≤130 字短推文 · 直给结论', en: 'Compact post · direct takeaway' },
  telegram: { zh: '频道速报体 · 要点与直达链接', en: 'Channel brief · clean bullets' },
  wechat_official: { zh: '完整导语 · 场景痛点与解法', en: 'Structured intro · solution summary' },
  wechat_channels: { zh: '短视频节奏 · 话题标签与互动引导', en: 'Short video hook · topic tags and engagement' },
};

export function releasePlatformSpecHint(platform: string, zh: boolean) {
  const entry = platformSpecHints[platform.toLowerCase()];
  return entry ? (zh ? entry.zh : entry.en) : '';
}

export function formatReleaseClipboardText(item: ReleaseKitItem) {
  const title = item.title.trim();
  const body = item.body.trim();
  if (title && body) return `${title}\n\n${body}`;
  return title || body;
}

export type ReleaseDeliveryFormat = 'video' | 'image_text';

export function defaultDeliveryFormat(platform: string): ReleaseDeliveryFormat {
  const key = platform.toLowerCase();
  if (key === 'xiaohongshu' || key === 'x' || key === 'wechat_official') {
    return 'image_text';
  }
  return 'video';
}

export function carouselSlideCount(platform: string): number {
  const key = platform.toLowerCase();
  if (key === 'xiaohongshu') return 5;
  if (key === 'x') return 4;
  return 4;
}

export function coverSampleTimes(durationSeconds: number): number[] {
  return sampleVideoTimes(durationSeconds, [0.15, 0.45, 0.8]);
}

export function carouselSampleTimes(durationSeconds: number, count: number): number[] {
  if (count <= 1) return sampleVideoTimes(durationSeconds, [0.15]);
  const ratios = Array.from({ length: count }, (_, index) => 0.1 + (0.78 * index) / (count - 1));
  return sampleVideoTimes(durationSeconds, ratios);
}

function sampleVideoTimes(durationSeconds: number, ratios: readonly number[]): number[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0.4) return [0];
  const maxTime = Math.max(0, durationSeconds - 0.15);
  return ratios.map((ratio) => Math.round(Math.min(maxTime, durationSeconds * ratio) * 100) / 100);
}
