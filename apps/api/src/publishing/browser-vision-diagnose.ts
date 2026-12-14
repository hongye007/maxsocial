import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { request } from 'node:https';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { z } from 'zod';
import {
  atomflowImageApiBase,
  decryptCreationKey,
  outboundProxy
} from '../system-settings/creation-channel-connection.js';
import type { ChannelConfig, RouteConfig } from '../system-settings/creation-channel-status.js';

export const browserVisionDiagnoseInputSchema = z.object({
  platform: z.string().trim().min(1).max(60),
  url: z.string().trim().max(2000).default(''),
  failedStep: z.enum(['video', 'caption', 'cover', 'submit', 'receipt', 'unknown']).default('unknown'),
  screenshotDataUrl: z
    .string()
    .trim()
    .max(2_000_000)
    .refine((value) => /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/u.test(value), 'Invalid screenshot data URL.'),
  elements: z
    .array(
      z.object({
        index: z.number().int().min(0).max(200),
        tag: z.string().max(32),
        text: z.string().max(120),
        role: z.string().max(40).optional(),
        ariaLabel: z.string().max(120).optional(),
        placeholder: z.string().max(120).optional(),
        disabled: z.boolean().optional()
      })
    )
    .max(60)
    .default([])
}).strict();

export type BrowserVisionDiagnoseInput = z.infer<typeof browserVisionDiagnoseInputSchema>;

export type BrowserVisionAction =
  | 'click_element'
  | 'dismiss_popup'
  | 'wait_upload'
  | 'retry_step'
  | 'already_published'
  | 'need_human';

export type BrowserVisionDiagnosisResult = {
  diagnosis: string;
  action: BrowserVisionAction;
  elementIndex?: number;
  reason?: string;
  humanGuidance?: string;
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
  if (trimmed === 'https://generativelanguage.googleapis.com' || trimmed === 'https://generativelanguage.googleapis.com/v1beta') {
    return 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
  }
  return `${trimmed}/v1/chat/completions`;
}

async function resolveVisionEndpoint(
  db: Pick<Prisma.TransactionClient, 'systemSetting'>,
  workspaceId: string
): Promise<ResolvedVisionEndpoint> {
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
      // Avoid image-only models (e.g. gpt-image-2) for chat completions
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

  throw new BadRequestException('请在工作区「设置 → 创作工具」配置支持视觉的 OpenAI / Gemini / Atomflow 语言模型后使用 AI 视觉诊断。');
}

function fallbackDomHeuristicDiagnosis(input: BrowserVisionDiagnoseInput, note?: string): BrowserVisionDiagnosisResult {
  const findEnabled = (pattern: RegExp) =>
    input.elements.find((el) => !el.disabled && pattern.test(`${el.text} ${el.ariaLabel ?? ''}`.trim()));

  if (/\/tiktokstudio\/content|\/creator-micro\/content\/manage|\/platform\/post\/list/i.test(input.url)) {
    return {
      diagnosis: '页面已跳转至平台作品管理页，作品已提交发布。',
      action: 'already_published',
      reason: note ?? '本地 DOM 诊断识别到作品列表页路由',
      model: 'local-dom-heuristic'
    };
  }

  const popupCancel = findEnabled(/^(取消|跳过|知道了|关闭|以后再说|Cancel|Skip|Not now|Close)$/i);
  if (popupCancel && input.elements.some((el) => /自动内容检查|未保存|Automatic content check/i.test(el.text))) {
    return {
      diagnosis: `检测到遮挡弹窗，将自动点击「${popupCancel.text}」关闭后继续。`,
      action: 'dismiss_popup',
      elementIndex: popupCancel.index,
      reason: note ?? '本地 DOM 诊断识别到非关键确认弹窗',
      model: 'local-dom-heuristic'
    };
  }

  if (input.failedStep === 'cover') {
    const uploadTab = findEnabled(/^(上传封面|Upload cover|本地上传)$/i);
    if (uploadTab) {
      return {
        diagnosis: `已定位到「${uploadTab.text}」标签，点击后注入作品封面。`,
        action: 'click_element',
        elementIndex: uploadTab.index,
        reason: note ?? '本地 DOM 诊断定位封面上传入口',
        model: 'local-dom-heuristic'
      };
    }
    const editCover = findEnabled(/^(编辑封面|Edit cover|更换封面|设置封面)$/i);
    if (editCover) {
      return {
        diagnosis: `已定位到「${editCover.text}」按钮，点击打开封面编辑器。`,
        action: 'click_element',
        elementIndex: editCover.index,
        reason: note ?? '本地 DOM 诊断定位封面编辑按钮',
        model: 'local-dom-heuristic'
      };
    }
  }

  if (input.failedStep === 'submit') {
    const publishBtn = findEnabled(/^(发布|立即发布|确认发布|Post|Publish|Post now)$|post_video_button|publish-button/i);
    if (publishBtn) {
      return {
        diagnosis: `已定位到可用的「${publishBtn.text || '发布'}」按钮，尝试自动点击提交。`,
        action: 'click_element',
        elementIndex: publishBtn.index,
        reason: note ?? '本地 DOM 诊断识别发布按钮已就绪',
        model: 'local-dom-heuristic'
      };
    }
    const disabledPublish = input.elements.find(
      (el) => el.disabled && /^(发布|立即发布|确认发布|Post|Publish)$|post_video_button|publish-button/i.test(`${el.text} ${el.ariaLabel ?? ''}`.trim())
    );
    if (disabledPublish) {
      return {
        diagnosis: '视频仍在上传或平台转码校验中，「发布」按钮暂未就绪，将继续自动等待。',
        action: 'wait_upload',
        reason: note ?? '检测到发布按钮处于禁用状态',
        model: 'local-dom-heuristic'
      };
    }
  }

  return {
    diagnosis: '当前页面未匹配到可自动点击的目标按钮，建议放大内置窗口核对。',
    action: 'need_human',
    reason: note ?? '未配置多模态语言模型，已启用本地 DOM 启发式诊断',
    humanGuidance: '请点击右侧「放大」查看当前平台页面状态；如需启用多模态看图诊断，请在「设置 → 创作工具」配置 OpenAI 或 Gemini 语言模型。',
    model: 'local-dom-heuristic'
  };
}

export async function runBrowserVisionDiagnosis(
  db: Pick<Prisma.TransactionClient, 'systemSetting'>,
  workspaceId: string,
  input: BrowserVisionDiagnoseInput
): Promise<BrowserVisionDiagnosisResult> {
  let resolved: ResolvedVisionEndpoint;
  try {
    resolved = await resolveVisionEndpoint(db, workspaceId);
  } catch {
    return fallbackDomHeuristicDiagnosis(input, '工作区暂未配置语言模型，已自动降级为本地 DOM 诊断');
  }
  const proxy = await outboundProxy();

  const elementsSummary = input.elements
    .map((el) => `[${el.index}] <${el.tag}>${el.role ? ` role=${el.role}` : ''}${el.disabled ? ' (disabled)' : ''} text="${el.text}"${el.ariaLabel ? ` aria="${el.ariaLabel}"` : ''}${el.placeholder ? ` placeholder="${el.placeholder}"` : ''}`)
    .join('\n');

  const systemPrompt = [
    'You are a careful browser publishing supervisor for MaxSocial.',
    'Inspect the screenshot and numbered interactive elements from a creator publishing page.',
    'Return ONLY valid JSON matching this schema:',
    '{"diagnosis":"简短中文诊断(<=60字)","action":"click_element|dismiss_popup|wait_upload|retry_step|already_published|need_human","elementIndex":number_or_null,"reason":"简短中文原因","humanGuidance":"仅当action=need_human时填写给用户的清晰中文指导"}',
    'Rules:',
    '1. If you see a CAPTCHA / slider verification / QR login / 2FA / policy violation block, ALWAYS return action="need_human" with clear Chinese humanGuidance. NEVER try to solve CAPTCHAs.',
    '2. If a video is visibly still uploading or processing (e.g. percentage bar, spinner), return action="wait_upload".',
    '3. If a non-critical modal/popup (like auto content check, draft restore, cookie notice, tooltip) is blocking the page, return action="dismiss_popup" with the elementIndex of its close/cancel button.',
    '4. If the failedStep can be unblocked by clicking a specific visible enabled button/tab (e.g. 编辑封面 / 上传封面 / 确认 / 发布), return action="click_element" with its exact elementIndex.',
    '5. If the page clearly shows the video has already been published or redirected to the posts management list, return action="already_published".',
    '6. Otherwise return action="retry_step" or action="need_human".'
  ].join('\n');

  const userText = [
    `Platform: ${input.platform}`,
    `Current URL: ${input.url || '(unknown)'}`,
    `Stuck / Failed Step: ${input.failedStep}`,
    'Visible interactive elements:',
    elementsSummary || '(none detected)'
  ].join('\n');

  const payload = JSON.stringify({
    model: resolved.model,
    temperature: 0.1,
    max_tokens: 350,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: [
          { type: 'text', text: userText },
          { type: 'image_url', image_url: { url: input.screenshotDataUrl, detail: 'low' } }
        ]
      }
    ]
  });

  const parsedUrl = new URL(resolved.endpointUrl);
  if (parsedUrl.protocol !== 'https:') {
    throw new BadRequestException('AI 视觉诊断仅支持 HTTPS 模型端点。');
  }

  const rawText = await new Promise<string>((resolvePromise, reject) => {
    const req = request(
      resolved.endpointUrl,
      {
        method: 'POST',
        signal: AbortSignal.timeout(35_000),
        agent: proxy ? new HttpsProxyAgent(proxy) : undefined,
        headers: {
          Authorization: `Bearer ${resolved.apiKey}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        }
      },
      (response) => {
        const chunks: Buffer[] = [];
        let length = 0;
        response.on('error', reject);
        response.on('data', (chunk: Buffer) => {
          length += chunk.length;
          if (length > 2 * 1024 * 1024) response.destroy(new Error('response too large'));
          else chunks.push(chunk);
        });
        response.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if ((response.statusCode ?? 500) !== 200) {
            return reject(new ServiceUnavailableException(`AI 视觉诊断模型返回 HTTP ${response.statusCode ?? 500}。`));
          }
          try {
            const json = JSON.parse(body) as { choices?: Array<{ message?: { content?: string } }> };
            const content = json.choices?.[0]?.message?.content;
            if (typeof content !== 'string' || !content.trim()) return reject(new Error('empty vision response'));
            resolvePromise(content);
          } catch (error) {
            reject(error);
          }
        });
      }
    );
    req.on('error', reject);
    req.end(payload);
  }).catch(() => null);

  if (!rawText) {
    return fallbackDomHeuristicDiagnosis(input, '视觉语言模型当前不可用，已自动降级为本地 DOM 启发式诊断');
  }

  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/u, '').trim();
  const responseSchema = z.object({
    diagnosis: z.string().trim().min(1).max(200),
    action: z.enum(['click_element', 'dismiss_popup', 'wait_upload', 'retry_step', 'already_published', 'need_human']),
    elementIndex: z.number().int().min(0).max(200).nullable().optional(),
    reason: z.string().trim().max(200).optional(),
    humanGuidance: z.string().trim().max(300).nullable().optional()
  });

  let parsed: z.infer<typeof responseSchema>;
  try {
    parsed = responseSchema.parse(JSON.parse(cleaned));
  } catch {
    return {
      diagnosis: 'AI 视觉分析未能返回结构化决策，请人工核对内置发布窗口。',
      action: 'need_human',
      humanGuidance: '请点击右侧「放大」查看当前平台页面状态并手动完成当前步骤。',
      model: resolved.model
    };
  }

  return {
    diagnosis: parsed.diagnosis,
    action: parsed.action,
    ...(typeof parsed.elementIndex === 'number' ? { elementIndex: parsed.elementIndex } : {}),
    ...(parsed.reason ? { reason: parsed.reason } : {}),
    ...(parsed.humanGuidance ? { humanGuidance: parsed.humanGuidance } : {}),
    model: resolved.model
  };
}
