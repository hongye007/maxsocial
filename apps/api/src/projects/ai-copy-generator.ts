import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { Prisma } from '@maxsocial/db';
import type { ChannelPlatform } from '@maxsocial/shared';
import { decryptCreationKey } from '../system-settings/creation-channel-connection.js';
import { managedArtifactPath } from './managed-artifacts.js';
import type { ManagedCreatorBrief } from './creator-release-compat.js';

const execFileAsync = promisify(execFile);

interface ChannelConfig {
  encryptedKey?: string;
  url?: string;
  model?: string;
}

interface RouteConfig {
  providerId?: string;
  primaryProviderId?: string;
}

interface ResolvedCopyEndpoint {
  endpointUrl: string;
  apiKey: string;
  model: string;
}

const ATOMFLOW_BASE = 'https://www.atomflow.ai/api/openai/v1';

function normalizeChatCompletionsUrl(rawBase: string): string {
  const trimmed = rawBase.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  if (trimmed.endsWith('/v1') || trimmed.endsWith('/openai')) return `${trimmed}/chat/completions`;
  if (trimmed.includes('generativelanguage.googleapis.com') && !trimmed.includes('/openai')) {
    return 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
  }
  return `${trimmed}/v1/chat/completions`;
}

async function resolveCopyEndpoint(
  db: Pick<Prisma.TransactionClient, 'systemSetting'>,
  workspaceId: string
): Promise<ResolvedCopyEndpoint | null> {
  const keys = [
    'creation_channel.language.default',
    'creation_channel.language.openai',
    'creation_channel.language.gemini',
    'creation_channel.image.default',
    'creation_channel.image.openai',
    'creation_channel.image.atomflow'
  ];
  const rows = await db.systemSetting.findMany({ where: { workspaceId, key: { in: keys } } });
  const map = new Map(rows.map((row) => [row.key, row.value]));

  const tryConfig = (configKey: string, defaultBase: string, defaultModel: string): ResolvedCopyEndpoint | null => {
    const cfg = map.get(configKey) as ChannelConfig | undefined;
    if (!cfg?.encryptedKey) return null;
    try {
      const apiKey = decryptCreationKey(cfg.encryptedKey);
      const baseUrl = cfg.url?.trim() || defaultBase;
      const model = cfg.model?.trim() || defaultModel;
      const chatModel = /image|dall-e|imagen/i.test(model) ? defaultModel : model;
      return { endpointUrl: normalizeChatCompletionsUrl(baseUrl), apiKey, model: chatModel };
    } catch {
      return null;
    }
  };

  const langRoute = map.get('creation_channel.language.default') as RouteConfig | undefined;
  const primaryLang = langRoute?.primaryProviderId ?? langRoute?.providerId;
  if (primaryLang === 'openai') {
    const found = tryConfig('creation_channel.language.openai', 'https://api.openai.com/v1', 'gpt-4o-mini');
    if (found) return found;
  }
  if (primaryLang === 'gemini') {
    const found = tryConfig('creation_channel.language.gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-2.5-flash');
    if (found) return found;
  }

  for (const [key, base, model] of [
    ['creation_channel.language.openai', 'https://api.openai.com/v1', 'gpt-4o-mini'],
    ['creation_channel.language.gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-2.5-flash'],
    ['creation_channel.image.openai', ATOMFLOW_BASE, 'gpt-4o-mini'],
    ['creation_channel.image.atomflow', ATOMFLOW_BASE, 'gpt-4o-mini']
  ] as const) {
    const found = tryConfig(key, base, model);
    if (found) return found;
  }

  if (process.env.OPENAI_API_KEY) {
    return {
      endpointUrl: 'https://api.openai.com/v1/chat/completions',
      apiKey: process.env.OPENAI_API_KEY,
      model: 'gpt-4o-mini'
    };
  }
  return null;
}

async function extractVisualFrameDataUrl(
  db: Pick<Prisma.TransactionClient, 'fileVersion'>,
  workspaceId: string,
  projectId: string,
  assets: Array<{
    id: string;
    filename: string;
    contentType: string;
    storageMode: string;
    storageUrl: string | null;
    agentArtifactId: string | null;
    metadata: unknown;
    kind: string;
  }>
): Promise<string | null> {
  // Prefer cover/image first, otherwise extract first keyframe from video
  const imageAsset = assets.find((a) => a.kind === 'cover' || a.contentType.startsWith('image/'));
  const videoAsset = assets.find((a) => a.contentType.startsWith('video/'));
  const target = imageAsset ?? videoAsset;
  if (!target) return null;

  let storageKey = target.agentArtifactId;
  if (target.storageMode === 'creator_upload') {
    const meta = target.metadata as { fileVersionId?: string } | null;
    if (meta?.fileVersionId) {
      const version = await db.fileVersion.findFirst({
        where: {
          id: meta.fileVersionId,
          workspaceId,
          references: { some: { projectId, workspaceId } },
          storageObject: { state: 'committed' }
        },
        include: { storageObject: true }
      });
      storageKey = version?.storageObject.key ?? null;
    }
  } else if (target.storageMode === 'managed_artifact' && !storageKey) {
    storageKey = target.storageUrl?.startsWith('maxsocial-artifact://')
      ? target.storageUrl.slice('maxsocial-artifact://'.length)
      : target.id;
  }
  if (!storageKey) return null;

  let filePath = managedArtifactPath(workspaceId, storageKey);
  let info = await stat(filePath).catch(() => null);
  if (!info) {
    const fallbackVersion = await db.fileVersion.findFirst({
      where: {
        workspaceId,
        filename: target.filename,
        references: { some: { projectId, workspaceId } },
        storageObject: { state: 'committed' }
      },
      include: { storageObject: true },
      orderBy: { createdAt: 'desc' }
    });
    if (fallbackVersion?.storageObject.key) {
      filePath = managedArtifactPath(workspaceId, fallbackVersion.storageObject.key);
      info = await stat(filePath).catch(() => null);
    }
  }
  if (!info || info.size <= 0) return null;

  try {
    if (target.contentType.startsWith('image/')) {
      const buf = await readFile(filePath);
      const mime = target.contentType.includes('png') ? 'image/png' : 'image/jpeg';
      return `data:${mime};base64,${buf.toString('base64')}`;
    }
    const { stdout } = await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-ss', '0.4',
        '-i', filePath,
        '-frames:v', '1',
        '-vf', "scale='min(720,iw)':-2",
        '-q:v', '4',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        'pipe:1'
      ],
      { encoding: 'buffer', maxBuffer: 6 * 1024 * 1024, timeout: 15_000 }
    );
    if (stdout && stdout.length > 1000) {
      return `data:image/jpeg;base64,${stdout.toString('base64')}`;
    }
  } catch {
    // Fallback to frame 0 if video is shorter than 0.4s
    try {
      const { stdout } = await execFileAsync(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel', 'error',
          '-i', filePath,
          '-frames:v', '1',
          '-vf', "scale='min(720,iw)':-2",
          '-q:v', '4',
          '-f', 'image2pipe',
          '-vcodec', 'mjpeg',
          'pipe:1'
        ],
        { encoding: 'buffer', maxBuffer: 6 * 1024 * 1024, timeout: 15_000 }
      );
      if (stdout && stdout.length > 1000) {
        return `data:image/jpeg;base64,${stdout.toString('base64')}`;
      }
    } catch {
      return null;
    }
  }
  return null;
}

const PLATFORM_STYLE_HINTS: Record<string, string> = {
  douyin: '抖音短视频：标题 12~22 字强钩子/氛围感/引发互动，正文简短自然口语化（2~3 句），末尾带 4~6 个抖音热门 #话题标签。',
  xiaohongshu: '小红书：标题 14~20 字带情绪价值/穿搭或氛围关键词（可适度用 1~2 个 emoji），正文真诚分享口吻（3~5 行），末尾带 5~8 个小红书精准 #标签。',
  tiktok: 'TikTok: short catchy English or bilingual hook title (under 60 chars), casual relatable 1-2 line caption, and 4-6 trending #hashtags.',
  instagram: 'Instagram Reels: aesthetic concise title/hook, clean lifestyle 2-line caption, and 5-8 curated #hashtags.',
  youtube: 'YouTube Shorts: high-CTR concise title (under 50 chars), brief engaging description with CTA, and 3-5 #Shorts / niche tags.',
  bilibili: 'B站：有网感、自然不尬的标题（15~28字），简短弹幕互动引导正文，带 4~5 个 #标签。',
  wechat_channels: '微信视频号：亲切自然、有质感与共鸣的标题和简短正文，带 3~5 个 #话题标签。'
};

function isBoilerplateText(text: string | undefined): boolean {
  if (!text) return true;
  return /由工具库|直接进入审片|直出成片|导入工具库|动作复刻作品|角色替换作品/.test(text);
}

export async function generateAiManagedPlatformCopy(input: {
  db: Pick<Prisma.TransactionClient, 'systemSetting' | 'fileVersion'>;
  workspaceId: string;
  projectId: string;
  projectTitle: string;
  brief: ManagedCreatorBrief;
  platform: ChannelPlatform;
  previousTitles?: string[];
  assets: Array<{
    id: string;
    filename: string;
    contentType: string;
    storageMode: string;
    storageUrl: string | null;
    agentArtifactId: string | null;
    metadata: unknown;
    kind: string;
  }>;
}): Promise<{ title: string; body: string; model: string } | null> {
  const endpoint = await resolveCopyEndpoint(input.db, input.workspaceId);
  if (!endpoint) return null;

  const frameDataUrl = await extractVisualFrameDataUrl(input.db, input.workspaceId, input.projectId, input.assets);
  const styleHint = PLATFORM_STYLE_HINTS[input.platform] ?? '自然真实的社媒短视频发布标题、简短正文与 4~6 个精准 #话题标签。';

  const contextLines: string[] = [];
  const briefObj = input.brief as unknown as { topic?: string; coreArgument?: string; facts?: string[]; keyPoints?: string[] };
  if (!isBoilerplateText(input.projectTitle)) contextLines.push(`作品参考标题：${input.projectTitle}`);
  if (!isBoilerplateText(briefObj.topic)) contextLines.push(`主题：${briefObj.topic}`);
  if (!isBoilerplateText(briefObj.coreArgument)) contextLines.push(`核心内容：${briefObj.coreArgument}`);
  const cleanFacts = [...(briefObj.facts ?? []), ...(briefObj.keyPoints ?? [])].filter((f) => !isBoilerplateText(f));
  if (cleanFacts.length) contextLines.push(`补充要点：${cleanFacts.join('；')}`);
  const cleanPrev = (input.previousTitles ?? []).filter((t) => !isBoilerplateText(t)).slice(-3);
  if (cleanPrev.length) contextLines.push(`请换一个全新角度，不要重复以下已有标题：${cleanPrev.join(' / ')}`);

  const systemPrompt =
    '你是顶级短视频与社媒爆款运营文案专家。请根据画面内容与平台调性，生成真实、自然、高点击率、像真人博主随手发的发布标题与正文话题。' +
    '绝对禁止出现“工具库”“动作复刻”“角色替换”“审片”“成片”“AI生成”等内部工作流词汇！' +
    '必须严格返回 JSON 对象：{"title": "...", "body": "..."}，不要包含额外解释或 markdown 代码块。';

  const userText = [
    `目标平台：${input.platform}`,
    `平台风格要求：${styleHint}`,
    contextLines.length ? contextLines.join('\n') : '请直接观察画面中的人物颜值、穿搭风格、场景光影与氛围，创作极具网感和真实分享欲的标题与正文。',
    `创意随机种子：${Date.now() % 100000}`
  ].join('\n');

  const userContent = frameDataUrl
    ? [
        { type: 'text', text: userText },
        { type: 'image_url', image_url: { url: frameDataUrl } }
      ]
    : userText;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    const res = await fetch(endpoint.endpointUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${endpoint.apiKey}`
      },
      body: JSON.stringify({
        model: endpoint.model,
        temperature: 0.85,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent }
        ]
      }),
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = payload.choices?.[0]?.message?.content?.trim();
    if (!raw) return null;

    const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const startIdx = jsonStr.indexOf('{');
    const endIdx = jsonStr.lastIndexOf('}');
    if (startIdx < 0 || endIdx <= startIdx) return null;

    const parsed = JSON.parse(jsonStr.slice(startIdx, endIdx + 1)) as { title?: unknown; body?: unknown };
    const title = typeof parsed.title === 'string' ? parsed.title.trim() : '';
    const body = typeof parsed.body === 'string' ? parsed.body.trim() : '';
    if (!title || !body) return null;

    return { title, body, model: endpoint.model };
  } catch {
    return null;
  }
}
