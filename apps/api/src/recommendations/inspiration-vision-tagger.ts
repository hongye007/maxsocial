import type { Prisma } from '@maxsocial/db';
import {
  inspirationIntentSchema,
  type InspirationIntent
} from '@maxsocial/shared';
import {
  atomflowImageApiBase,
  decryptCreationKey
} from '../system-settings/creation-channel-connection.js';
import type { ChannelConfig, RouteConfig } from '../system-settings/creation-channel-status.js';

export type VisionTagResult = {
  intent: InspirationIntent;
  tags: string[];
  summaryTitle?: string;
  model: string;
};

type ResolvedVisionEndpoint = {
  endpointUrl: string;
  apiKey: string;
  model: string;
};

function normalizeChatCompletionsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/u, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  if (trimmed.endsWith('/v1') || trimmed.endsWith('/openai')) return `${trimmed}/chat/completions`;
  if (
    trimmed === 'https://generativelanguage.googleapis.com' ||
    trimmed === 'https://generativelanguage.googleapis.com/v1beta'
  ) {
    return 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
  }
  return `${trimmed}/v1/chat/completions`;
}

async function resolveVisionEndpoint(
  db: Pick<Prisma.TransactionClient, 'systemSetting'>,
  workspaceId: string
): Promise<ResolvedVisionEndpoint | null> {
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

  const tryConfig = (configKey: string, defaultBase: string, defaultModel: string): ResolvedVisionEndpoint | null => {
    const cfg = map.get(configKey) as ChannelConfig | undefined;
    if (!cfg?.encryptedKey) return null;
    try {
      const apiKey = decryptCreationKey(cfg.encryptedKey);
      const baseUrl = cfg.url?.trim() || defaultBase;
      const model = cfg.model?.trim() || defaultModel;
      const visionModel = /image|dall-e|imagen/i.test(model) ? defaultModel : model;
      return { endpointUrl: normalizeChatCompletionsUrl(baseUrl), apiKey, model: visionModel };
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
    ['creation_channel.image.openai', atomflowImageApiBase, 'gpt-4o-mini'],
    ['creation_channel.image.atomflow', atomflowImageApiBase, 'gpt-4o-mini']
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

export function isPlaceholderInspirationTitle(title: string): boolean {
  const t = title.trim();
  return (
    /^在抖音记录美好生活/u.test(t) ||
    /^TikTok链接/iu.test(t) ||
    /^抖音链接/u.test(t) ||
    /^小红书链接/u.test(t) ||
    /^https?:\/\//i.test(t)
  );
}

/**
 * Classifies a video inspiration item by inspecting its representative keyframe image
 * using the workspace's configured multimodal LLM. Returns null gracefully if no
 * vision provider is configured or if the call fails.
 */
export async function classifyInspirationByVision(params: {
  db: Pick<Prisma.TransactionClient, 'systemSetting'>;
  workspaceId: string;
  imageBytes: Buffer;
  currentTitle: string;
}): Promise<VisionTagResult | null> {
  const endpoint = await resolveVisionEndpoint(params.db, params.workspaceId);
  if (!endpoint) return null;

  const dataUrl = `data:image/jpeg;base64,${params.imageBytes.toString('base64')}`;
  const prompt = [
    '你是短视频灵感库分类专家。请观察这张视频关键帧截图，返回严格 JSON（不要 markdown 代码块）：',
    '{',
    '  "intent": "replicate_subject" | "deconstruct_style" | "topic_source" | "raw_broll",',
    '  "tags": ["2到4个简短中文标签，每个2-6字"],',
    '  "summaryTitle": "10到18字的画面简短描述（中文）"',
    '}',
    '分类规则：',
    '- replicate_subject：画面以模特、美女、穿搭、热舞、街拍、颜值人像、身材展示或动作姿态为主，适合人物与动作复刻参考。',
    '- deconstruct_style：画面以知识科普、商业拆解、口播讲解、字幕排版、数据图表、产品动画、软件演示、教程干货为主，适合分析爆款特点与风格复刻。',
    '- topic_source：新闻资讯、事件现场、热点讨论素材。',
    '- raw_broll：纯风景、空镜、转场特效或无明确主题素材。',
    `当前标题：${params.currentTitle}`
  ].join('\n');

  const isAtomflow = /atomflow/i.test(endpoint.endpointUrl);
  const candidateModels = isAtomflow
    ? [...new Set(['gpt-5.6-luna', 'gpt-6-luna', endpoint.model, 'gpt-4o-mini', 'gpt-4o', 'gemini-2.5-flash'])]
    : [...new Set([endpoint.model, 'gpt-4o-mini', 'gpt-4o', 'gemini-2.5-flash', 'gpt-5.6-luna'])];

  for (const model of candidateModels) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18_000);
    try {
      const response = await fetch(endpoint.endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${endpoint.apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: 240,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: dataUrl, detail: 'low' } }
              ]
            }
          ]
        }),
        signal: controller.signal
      });
      if (!response.ok) {
        const errBody = (await response.text().catch(() => '')).slice(0, 140);
        console.warn(`[inspiration-vision] model ${model} HTTP ${response.status}: ${errBody}`);
        continue;
      }
      const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = json.choices?.[0]?.message?.content?.trim() ?? '';
      const jsonMatch = rawText.match(/\{[\s\S]*\}/u);
      if (!jsonMatch) continue;
      const parsed = JSON.parse(jsonMatch[0]) as {
        intent?: unknown;
        tags?: unknown;
        summaryTitle?: unknown;
      };
      const intentCheck = inspirationIntentSchema.safeParse(parsed.intent);
      if (!intentCheck.success) continue;

      const tags = Array.isArray(parsed.tags)
        ? parsed.tags
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim().replace(/^#/u, '').slice(0, 20))
            .filter(Boolean)
            .slice(0, 5)
        : [];
      const summaryTitle =
        typeof parsed.summaryTitle === 'string' && parsed.summaryTitle.trim().length >= 3
          ? parsed.summaryTitle.trim().slice(0, 80)
          : undefined;

      return {
        intent: intentCheck.data,
        tags,
        summaryTitle,
        model
      };
    } catch (caught) {
      console.warn(`[inspiration-vision] model ${model} failed:`, caught instanceof Error ? caught.message : String(caught));
    } finally {
      clearTimeout(timeout);
    }
  }

  return null;
}
