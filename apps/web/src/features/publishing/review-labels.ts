import type { FeedbackAction } from '../../lib/api/client';

const platformNames: Record<string, [string, string]> = {
  douyin: ['抖音', 'Douyin'], tiktok: ['TikTok', 'TikTok'], xiaohongshu: ['小红书', 'Xiaohongshu'], bilibili: ['B站', 'Bilibili'],
  youtube: ['YouTube', 'YouTube'], kuaishou: ['快手', 'Kuaishou'], wechat_channels: ['视频号', 'WeChat Channels'], weibo: ['微博', 'Weibo'],
  x: ['X', 'X'], twitter: ['X', 'X'], facebook: ['Facebook', 'Facebook'], instagram: ['Instagram', 'Instagram'], linkedin: ['LinkedIn', 'LinkedIn'],
  telegram: ['Telegram', 'Telegram'], github: ['GitHub', 'GitHub']
};
export const platformName = (platform: string, zh: boolean) => platform ? (platformNames[platform.toLowerCase()]?.[zh ? 0 : 1] ?? platform) : (zh ? '未标注平台' : 'Unknown platform');

/** How each platform's own dashboard composes "engagements"; shown as a hint so operators enter a consistent total. */
const engagementParts: Record<string, [string, string]> = {
  douyin: ['点赞 + 评论 + 分享 + 收藏', 'likes + comments + shares + saves'],
  tiktok: ['点赞 + 评论 + 分享 + 收藏', 'likes + comments + shares + saves'],
  xiaohongshu: ['点赞 + 收藏 + 评论 + 分享', 'likes + saves + comments + shares'],
  bilibili: ['点赞 + 投币 + 收藏 + 评论 + 分享', 'likes + coins + favourites + comments + shares'],
  youtube: ['点赞 + 评论 + 分享', 'likes + comments + shares']
};
export const engagementHint = (platform: string, zh: boolean) =>
  engagementParts[platform.toLowerCase()]?.[zh ? 0 : 1] ?? (zh ? '点赞、评论、分享、收藏等互动之和' : 'sum of likes, comments, shares, saves and similar');

export const feedbackActions: FeedbackAction[] = ['amplify', 'stabilize', 'test', 'hold'];
export const actionLabel = (action: FeedbackAction, zh: boolean) =>
  ({ amplify: zh ? '放大' : 'Amplify', stabilize: zh ? '稳定' : 'Stabilize', test: zh ? '测试' : 'Test', hold: zh ? '暂缓' : 'Hold' })[action];
export const actionTone = (action: FeedbackAction) =>
  ({ amplify: 'success', stabilize: 'info', test: 'warning', hold: 'neutral' } as const)[action];
export const actionMeaning = (action: FeedbackAction, zh: boolean) => ({
  amplify: zh ? '延展这个方向，并再次验证能否复现' : 'Extend this direction and check it repeats',
  stabilize: zh ? '保留结构，受控复用到相邻选题' : 'Keep the structure and reuse it on adjacent topics',
  test: zh ? '只改一个变量（钩子、角度或格式）做对照' : 'Change one variable (hook, angle or format) as a test',
  hold: zh ? '依据不足，先补数据再判断' : 'Not enough evidence yet; record more data first'
})[action];

export const percent = (value: number | null | undefined, digits = 1) => value === null || value === undefined ? '—' : `${(value * 100).toFixed(digits)}%`;
export const baselineText = (ratio: number | null) => ratio === null ? null : `${ratio >= 1 ? '+' : ''}${Math.round((ratio - 1) * 100)}%`;
