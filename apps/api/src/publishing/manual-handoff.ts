import { z } from 'zod';

export const handoffItemsSchema = z.array(z.object({
  variantVersionId: z.string().nullable().optional(), productionTaskId: z.string().nullable().optional(),
  variantId: z.string(), platform: z.string(), title: z.string(), body: z.string(), reviewStatus: z.string(),
  manualChecklist: z.array(z.string()),
  media: z.array(z.object({ assetId: z.string(), filename: z.string(), contentType: z.string(), byteSize: z.number() }))
}));

export function nativeHandoffUrl(platform: string, settings: unknown): string | null {
  if (settings && typeof settings === 'object' && 'nativeDestination' in settings && typeof settings.nativeDestination === 'string') {
    try { const url = new URL(settings.nativeDestination); if (url.protocol === 'https:') return url.href; } catch { /* Use the native default below. */ }
  }
  return ({ youtube: 'https://studio.youtube.com/', tiktok: 'https://www.tiktok.com/tiktokstudio', facebook: 'https://www.facebook.com/',
    x: 'https://x.com/compose/post', bilibili: 'https://member.bilibili.com/platform/upload/video/frame', douyin: 'https://creator.douyin.com/',
    xiaohongshu: 'https://creator.xiaohongshu.com/', instagram: 'https://www.instagram.com/',
    wechat_channels: 'https://channels.weixin.qq.com/platform/post/create', kuaishou: 'https://cp.kuaishou.com/article/publish/video' } as Record<string, string>)[platform] ?? null;
}

export function manualHandoffNextStatus(status: string, action: 'start' | 'failed' | 'published' | 'cancel') {
  if (action === 'cancel') return ['scheduled', 'failed', 'cancelled'].includes(status) ? 'cancelled' as const : null;
  if (action === 'start') return ['scheduled', 'failed', 'publishing'].includes(status) ? 'publishing' as const : null;
  if (action === 'failed') return status === 'publishing' ? 'failed' as const : null;
  return ['publishing', 'published'].includes(status) ? 'published' as const : null;
}

export function isBrowserHandoffEvidence(platform: string | null, value: string | undefined) {
  const url = value ? URL.parse(value) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const { hostname, pathname } = url;
  const matches = (domain: string) => hostname === domain || hostname === `www.${domain}`;
  const shortCode = /^\/[a-zA-Z0-9_-]+\/?$/u;
  if (platform === 'x') return (matches('x.com') || matches('twitter.com')) && /^\/(?:[^/]+|i\/web)\/status\/\d+(?:\/|$)/u.test(pathname);
  if (platform === 'tiktok') return (matches('tiktok.com') && /^\/(?:@[^/]+\/(?:video|photo)\/\d+|t\/[a-zA-Z0-9_-]+)(?:\/|$)/u.test(pathname))
    || (['vm.tiktok.com', 'vt.tiktok.com'].includes(hostname) && shortCode.test(pathname));
  if (platform === 'douyin') return (matches('douyin.com') && /^\/(?:video|note)\/\d+(?:\/|$)/u.test(pathname))
    || (hostname === 'v.douyin.com' && shortCode.test(pathname));
  if (platform === 'xiaohongshu') return (matches('xiaohongshu.com') && /^\/(?:explore|discovery\/item)\/[a-f0-9]+(?:\/|$)/iu.test(pathname))
    || ((matches('xhslink.com') || matches('xhslink.cn')) && /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\/?$/u.test(pathname));
  if (platform === 'wechat_channels') return (matches('weixin.qq.com') && /^\/sph\/[a-zA-Z0-9_-]+(?:\/|$)/iu.test(pathname))
    || hostname === 'channels.weixin.qq.com';
  if (platform === 'kuaishou') return (matches('kuaishou.com') && /^\/(?:short-video|fw\/photo)\/[a-zA-Z0-9_-]+(?:\/|$)/iu.test(pathname))
    || (['v.kuaishou.com', 'c.kuaishou.com'].includes(hostname) && shortCode.test(pathname));
  return false;
}
