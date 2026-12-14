import { z } from 'zod';

export const customChannelDeliveryProtocolSchema = z.enum([
  'webhook_v1',
  'git_markdown',
  'manual_handoff'
]);
export type CustomChannelDeliveryProtocol = z.infer<typeof customChannelDeliveryProtocolSchema>;

export const customChannelContentFormatSchema = z.enum([
  'markdown',
  'mdx',
  'html',
  'plain_text'
]);
export type CustomChannelContentFormat = z.infer<typeof customChannelContentFormatSchema>;

export const customChannelMediaModeSchema = z.enum(['text', 'images', 'video', 'mixed']);
export type CustomChannelMediaMode = z.infer<typeof customChannelMediaModeSchema>;

export const customChannelFieldTypeSchema = z.enum([
  'text',
  'textarea',
  'number',
  'boolean',
  'select',
  'url',
  'tags'
]);
export type CustomChannelFieldType = z.infer<typeof customChannelFieldTypeSchema>;

export const customChannelFieldSchema = z.object({
  key: z.string().trim().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,48}$/, 'Field key must start with a letter and use letters, numbers, _ or -'),
  label: z.string().trim().min(1).max(80),
  type: customChannelFieldTypeSchema,
  required: z.boolean().default(false),
  placeholder: z.string().max(200).optional(),
  defaultValue: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  options: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  pattern: z.string().max(200).optional(),
  minLength: z.number().int().min(0).max(50_000).optional(),
  maxLength: z.number().int().min(1).max(200_000).optional()
}).strict();
export type CustomChannelField = z.infer<typeof customChannelFieldSchema>;

export const customChannelFormatSpecSchema = z.object({
  contentFormat: customChannelContentFormatSchema.default('markdown'),
  mediaModes: z.array(customChannelMediaModeSchema).min(1).max(4).default(['text', 'images']),
  title: z.object({
    required: z.boolean().default(true),
    minLength: z.number().int().min(0).max(500).optional(),
    maxLength: z.number().int().min(1).max(500).optional()
  }).strict().default({ required: true, maxLength: 120 }),
  body: z.object({
    required: z.boolean().default(true),
    minLength: z.number().int().min(0).max(100_000).optional(),
    maxLength: z.number().int().min(1).max(200_000).optional()
  }).strict().default({ required: true, maxLength: 50_000 }),
  cover: z.object({
    required: z.boolean().default(false),
    aspectRatioHint: z.string().max(40).optional()
  }).strict().default({ required: false }),
  tags: z.object({
    required: z.boolean().default(false),
    maxCount: z.number().int().min(0).max(50).optional()
  }).strict().default({ required: false, maxCount: 10 }),
  customFields: z.array(customChannelFieldSchema).max(30).default([]),
  outputTemplate: z.string().max(20_000).default('{{body}}')
}).strict();
export type CustomChannelFormatSpec = z.infer<typeof customChannelFormatSpecSchema>;

export const customChannelDeliveryConfigSchema = z.object({
  // webhook_v1
  endpointUrl: z.string().trim().max(1000).optional(),
  method: z.enum(['POST', 'PUT']).default('POST').optional(),
  authHeaderName: z.string().trim().max(120).optional(),
  authHeaderPrefix: z.string().max(60).optional(),
  signHmacHeader: z.string().trim().max(120).optional(),
  extraHeaders: z.record(z.string().max(80), z.string().max(500)).optional(),
  // git_markdown
  gitProvider: z.enum(['github']).default('github').optional(),
  repoOwner: z.string().trim().max(120).optional(),
  repoName: z.string().trim().max(120).optional(),
  branch: z.string().trim().max(120).optional(),
  pathTemplate: z.string().trim().max(300).optional(),
  commitMessageTemplate: z.string().trim().max(300).optional(),
  siteBaseUrl: z.string().trim().max(500).optional(),
  // manual_handoff
  adminUrl: z.string().trim().max(1000).optional(),
  handoffInstructions: z.string().max(2000).optional()
}).strict();
export type CustomChannelDeliveryConfig = z.infer<typeof customChannelDeliveryConfigSchema>;

export const createCustomChannelInputSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,48}$/, 'Slug must use lowercase letters, numbers, and hyphens (2-49 chars)'),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  deliveryProtocol: customChannelDeliveryProtocolSchema,
  formatSpec: customChannelFormatSpecSchema,
  deliveryConfig: customChannelDeliveryConfigSchema.default({}),
  secret: z.string().max(4096).optional()
}).strict();
export type CreateCustomChannelInput = z.infer<typeof createCustomChannelInputSchema>;

export const updateCustomChannelInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  deliveryProtocol: customChannelDeliveryProtocolSchema.optional(),
  formatSpec: customChannelFormatSpecSchema.optional(),
  deliveryConfig: customChannelDeliveryConfigSchema.optional(),
  secret: z.string().max(4096).optional(),
  status: z.enum(['active', 'archived']).optional()
}).strict();
export type UpdateCustomChannelInput = z.infer<typeof updateCustomChannelInputSchema>;

export const customChannelContentInputSchema = z.object({
  title: z.string().max(500).default(''),
  body: z.string().max(200_000).default(''),
  tags: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  coverUrl: z.string().trim().max(2000).optional(),
  mediaUrls: z.array(z.string().trim().max(2000)).max(20).default([]),
  mediaMode: customChannelMediaModeSchema.default('text'),
  publishedAt: z.string().trim().max(80).optional(),
  customFields: z.record(z.string(), z.unknown()).default({})
}).strict();
export type CustomChannelContentInput = z.infer<typeof customChannelContentInputSchema>;

export const customChannelPublishInputSchema = customChannelContentInputSchema.extend({
  confirmation: z.literal('CONFIRM_CUSTOM_PUBLISH'),
  projectId: z.string().trim().max(120).optional()
}).strict();
export type CustomChannelPublishInput = z.infer<typeof customChannelPublishInputSchema>;

export const publishCloudSyncRestoreInputSchema = z.object({
  snapshotKey: z.string().trim().max(500).optional(),
  confirmation: z.literal('CONFIRM_CLOUD_RESTORE')
}).strict();
export type PublishCloudSyncRestoreInput = z.infer<typeof publishCloudSyncRestoreInputSchema>;

export const publishCloudClearLocalInputSchema = z.object({
  confirmation: z.literal('CONFIRM_CLEAR_LOCAL_CACHE')
}).strict();
export type PublishCloudClearLocalInput = z.infer<typeof publishCloudClearLocalInputSchema>;

export type CustomChannelValidationIssue = {
  field: string;
  code: string;
  message: string;
};

export function validateCustomChannelContent(
  spec: CustomChannelFormatSpec,
  input: CustomChannelContentInput
): { valid: boolean; issues: CustomChannelValidationIssue[] } {
  const issues: CustomChannelValidationIssue[] = [];
  const title = input.title.trim();
  const body = input.body.trim();

  if (!spec.mediaModes.includes(input.mediaMode)) {
    issues.push({
      field: 'mediaMode',
      code: 'media_mode_unsupported',
      message: `Media mode "${input.mediaMode}" is not allowed (expected: ${spec.mediaModes.join(', ')}).`
    });
  }

  if (spec.title.required && !title) {
    issues.push({ field: 'title', code: 'required', message: 'Title is required.' });
  }
  if (title && spec.title.minLength !== undefined && title.length < spec.title.minLength) {
    issues.push({ field: 'title', code: 'min_length', message: `Title must be at least ${spec.title.minLength} characters.` });
  }
  if (title && spec.title.maxLength !== undefined && title.length > spec.title.maxLength) {
    issues.push({ field: 'title', code: 'max_length', message: `Title exceeds ${spec.title.maxLength} characters (${title.length}).` });
  }

  if (spec.body.required && !body) {
    issues.push({ field: 'body', code: 'required', message: 'Body content is required.' });
  }
  if (body && spec.body.minLength !== undefined && body.length < spec.body.minLength) {
    issues.push({ field: 'body', code: 'min_length', message: `Body must be at least ${spec.body.minLength} characters.` });
  }
  if (body && spec.body.maxLength !== undefined && body.length > spec.body.maxLength) {
    issues.push({ field: 'body', code: 'max_length', message: `Body exceeds ${spec.body.maxLength} characters (${body.length}).` });
  }

  if (spec.cover.required && !input.coverUrl?.trim()) {
    issues.push({ field: 'coverUrl', code: 'required', message: 'Cover image is required.' });
  }

  if (spec.tags.required && input.tags.length === 0) {
    issues.push({ field: 'tags', code: 'required', message: 'At least one tag is required.' });
  }
  if (spec.tags.maxCount !== undefined && input.tags.length > spec.tags.maxCount) {
    issues.push({ field: 'tags', code: 'max_count', message: `Too many tags (${input.tags.length}/${spec.tags.maxCount}).` });
  }

  for (const field of spec.customFields) {
    const raw = input.customFields[field.key] ?? field.defaultValue;
    const isEmpty = raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim()) || (Array.isArray(raw) && raw.length === 0);
    if (field.required && isEmpty) {
      issues.push({ field: `customFields.${field.key}`, code: 'required', message: `${field.label} is required.` });
      continue;
    }
    if (isEmpty) continue;

    if (field.type === 'number') {
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(n)) {
        issues.push({ field: `customFields.${field.key}`, code: 'invalid_number', message: `${field.label} must be a valid number.` });
      }
      continue;
    }

    if (field.type === 'boolean') {
      if (typeof raw !== 'boolean' && raw !== 'true' && raw !== 'false') {
        issues.push({ field: `customFields.${field.key}`, code: 'invalid_boolean', message: `${field.label} must be true or false.` });
      }
      continue;
    }

    if (field.type === 'url') {
      const str = String(raw).trim();
      try {
        const parsed = new URL(str);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
      } catch {
        issues.push({ field: `customFields.${field.key}`, code: 'invalid_url', message: `${field.label} must be a valid http(s) URL.` });
      }
      continue;
    }

    if (field.type === 'select' && field.options?.length) {
      const str = String(raw).trim();
      if (!field.options.includes(str)) {
        issues.push({
          field: `customFields.${field.key}`,
          code: 'invalid_option',
          message: `${field.label} must be one of: ${field.options.join(', ')}.`
        });
      }
      continue;
    }

    if (field.type === 'text' || field.type === 'textarea') {
      const str = String(raw).trim();
      if (field.minLength !== undefined && str.length < field.minLength) {
        issues.push({ field: `customFields.${field.key}`, code: 'min_length', message: `${field.label} must be at least ${field.minLength} characters.` });
      }
      if (field.maxLength !== undefined && str.length > field.maxLength) {
        issues.push({ field: `customFields.${field.key}`, code: 'max_length', message: `${field.label} exceeds ${field.maxLength} characters.` });
      }
      if (field.pattern) {
        try {
          const regex = new RegExp(field.pattern);
          if (!regex.test(str)) {
            issues.push({ field: `customFields.${field.key}`, code: 'pattern_mismatch', message: `${field.label} does not match required format (${field.pattern}).` });
          }
        } catch {
          // Ignore invalid user regex safely
        }
      }
    }
  }

  return { valid: issues.length === 0, issues };
}

function yamlEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

function buildTemplateContext(spec: CustomChannelFormatSpec, input: CustomChannelContentInput): Record<string, string> {
  const iso = input.publishedAt?.trim() || new Date().toISOString();
  const dateObj = Number.isNaN(Date.parse(iso)) ? new Date() : new Date(iso);
  const yyyy = String(dateObj.getUTCFullYear());
  const mm = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getUTCDate()).padStart(2, '0');
  const resolvedFields: Record<string, unknown> = {};
  for (const field of spec.customFields) {
    const val = input.customFields[field.key] ?? field.defaultValue;
    if (val !== undefined && val !== null) resolvedFields[field.key] = val;
  }
  const slugFallback = String(resolvedFields.slug ?? input.title)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5-]+/g, '-')
    .replace(/^-+|-+$/g, '') || `post-${yyyy}${mm}${dd}`;

  const ctx: Record<string, string> = {
    title: input.title.trim(),
    title_yaml: yamlEscape(input.title.trim()),
    body: input.body,
    publishedAt: iso,
    date: `${yyyy}-${mm}-${dd}`,
    yyyy,
    mm,
    dd,
    slug: slugFallback,
    tags_json: JSON.stringify(input.tags),
    tags_csv: input.tags.join(', '),
    tags_hash: input.tags.map((tag) => `#${tag}`).join(' '),
    'cover.url': input.coverUrl?.trim() ?? '',
    coverUrl: input.coverUrl?.trim() ?? ''
  };

  for (const [k, v] of Object.entries(resolvedFields)) {
    const str = Array.isArray(v) ? v.join(', ') : String(v);
    ctx[`fields.${k}`] = str;
    ctx[`fields.${k}_yaml`] = yamlEscape(str);
    ctx[`fields.${k}_json`] = JSON.stringify(v);
  }
  return ctx;
}

export function renderCustomChannelTemplate(template: string, ctx: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, token: string) => {
    return Object.prototype.hasOwnProperty.call(ctx, token) ? ctx[token] : '';
  });
}

export function renderCustomChannelOutput(
  spec: CustomChannelFormatSpec,
  input: CustomChannelContentInput,
  channelMeta?: { slug: string; name: string; version: number }
): { rendered: string; payload: Record<string, unknown>; resolvedFields: Record<string, unknown> } {
  const ctx = buildTemplateContext(spec, input);
  const rendered = renderCustomChannelTemplate(spec.outputTemplate || '{{body}}', ctx);
  const resolvedFields: Record<string, unknown> = {};
  for (const field of spec.customFields) {
    const val = input.customFields[field.key] ?? field.defaultValue;
    if (val !== undefined) resolvedFields[field.key] = val;
  }
  const payload: Record<string, unknown> = {
    schemaVersion: 'maxsocial.publish-webhook.v1',
    channel: channelMeta ?? null,
    contentFormat: spec.contentFormat,
    title: input.title.trim(),
    body: input.body,
    rendered,
    tags: input.tags,
    coverUrl: input.coverUrl?.trim() || null,
    mediaUrls: input.mediaUrls,
    mediaMode: input.mediaMode,
    publishedAt: ctx.publishedAt,
    customFields: resolvedFields
  };
  return { rendered, payload, resolvedFields };
}

export function renderCustomChannelPath(
  pathTemplate: string,
  spec: CustomChannelFormatSpec,
  input: CustomChannelContentInput
): string {
  const ctx = buildTemplateContext(spec, input);
  const raw = renderCustomChannelTemplate(pathTemplate || 'content/posts/{{yyyy}}-{{mm}}-{{slug}}.md', ctx);
  return raw.replace(/^\/+/, '').replace(/\.\.+/g, '').replace(/\/+/g, '/');
}

export type CustomChannelPreset = {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  template: CreateCustomChannelInput;
};

export const customChannelPresets: readonly CustomChannelPreset[] = [
  {
    id: 'kevinsay_webhook',
    name: '凯文说 / 自建内容站（Webhook v1）',
    nameEn: 'KevinSay / Custom CMS (Webhook v1)',
    description: '适用于 kevinsay.top 或自建博客后台：按规范校验标题、Slug、摘要、专栏分类与 Markdown 正文，通过标准 Webhook JSON + HMAC 签名自动发布并返回文章链接。',
    descriptionEn: 'For kevinsay.top or custom CMS backends: validates title, slug, summary, category, and Markdown body, then delivers signed Webhook v1 JSON and records the returned URL.',
    template: {
      slug: 'kevinsay',
      name: '凯文说',
      description: '凯文说专栏发布渠道（kevinsay.top Webhook v1）',
      deliveryProtocol: 'webhook_v1',
      deliveryConfig: {
        endpointUrl: 'https://kevinsay.top/api/maxsocial/publish',
        method: 'POST',
        authHeaderName: 'Authorization',
        authHeaderPrefix: 'Bearer ',
        signHmacHeader: 'X-MaxSocial-Signature-256'
      },
      formatSpec: {
        contentFormat: 'markdown',
        mediaModes: ['text', 'images', 'mixed'],
        title: { required: true, minLength: 2, maxLength: 100 },
        body: { required: true, minLength: 20, maxLength: 100_000 },
        cover: { required: false, aspectRatioHint: '16:9' },
        tags: { required: false, maxCount: 8 },
        customFields: [
          {
            key: 'slug',
            label: '文章 Slug',
            type: 'text',
            required: true,
            placeholder: 'e.g. maxsocial-cloud-sync',
            pattern: '^[a-z0-9][a-z0-9-]{1,80}$',
            maxLength: 81
          },
          {
            key: 'summary',
            label: '文章摘要',
            type: 'textarea',
            required: true,
            placeholder: '一句话概括核心观点（用于列表页与 SEO）',
            maxLength: 300
          },
          {
            key: 'category',
            label: '专栏分类',
            type: 'select',
            required: true,
            defaultValue: 'AI 工具',
            options: ['AI 工具', '产品思考', '工程实践', '开源观察', '周报']
          },
          {
            key: 'isFeatured',
            label: '首页推荐',
            type: 'boolean',
            required: false,
            defaultValue: false
          }
        ],
        outputTemplate: [
          '---',
          'title: "{{title_yaml}}"',
          'slug: "{{fields.slug}}"',
          'date: "{{date}}"',
          'category: "{{fields.category_yaml}}"',
          'summary: "{{fields.summary_yaml}}"',
          'tags: {{tags_json}}',
          'cover: "{{cover.url}}"',
          'featured: {{fields.isFeatured}}',
          '---',
          '',
          '{{body}}'
        ].join('\n')
      }
    }
  },
  {
    id: 'personal_blog_git',
    name: '个人静态博客（Git + Markdown）',
    nameEn: 'Personal Static Blog (Git + Markdown)',
    description: '适用于 Astro / Hugo / Hexo / Next.js 博客：按 YAML Frontmatter 规范生成 Markdown 文件，直接提交到 GitHub 仓库触发自动构建发布。',
    descriptionEn: 'For Astro / Hugo / Hexo / Next.js blogs: renders YAML frontmatter + Markdown and commits directly to your GitHub repository.',
    template: {
      slug: 'personal-blog',
      name: '我的个人博客',
      description: 'GitHub Markdown 静态博客发布渠道',
      deliveryProtocol: 'git_markdown',
      deliveryConfig: {
        gitProvider: 'github',
        repoOwner: '',
        repoName: '',
        branch: 'main',
        pathTemplate: 'content/posts/{{yyyy}}-{{mm}}-{{slug}}.md',
        commitMessageTemplate: 'publish: {{title}}',
        siteBaseUrl: ''
      },
      formatSpec: {
        contentFormat: 'markdown',
        mediaModes: ['text', 'images', 'mixed'],
        title: { required: true, minLength: 2, maxLength: 120 },
        body: { required: true, minLength: 20, maxLength: 150_000 },
        cover: { required: false, aspectRatioHint: '16:9' },
        tags: { required: false, maxCount: 10 },
        customFields: [
          {
            key: 'slug',
            label: 'URL Slug',
            type: 'text',
            required: true,
            placeholder: 'my-new-post',
            pattern: '^[a-z0-9][a-z0-9-]{1,80}$',
            maxLength: 81
          },
          {
            key: 'summary',
            label: '摘要 (Description)',
            type: 'textarea',
            required: false,
            placeholder: 'SEO 与文章卡片摘要',
            maxLength: 300
          },
          {
            key: 'draft',
            label: '标记为草稿',
            type: 'boolean',
            required: false,
            defaultValue: false
          }
        ],
        outputTemplate: [
          '---',
          'title: "{{title_yaml}}"',
          'date: "{{publishedAt}}"',
          'slug: "{{fields.slug}}"',
          'description: "{{fields.summary_yaml}}"',
          'tags: {{tags_json}}',
          'cover: "{{cover.url}}"',
          'draft: {{fields.draft}}',
          '---',
          '',
          '{{body}}'
        ].join('\n')
      }
    }
  },
  {
    id: 'custom_column_manual',
    name: '自定义专栏 / 外部站点（规范化人工交接）',
    nameEn: 'Custom Publication (Structured Manual Handoff)',
    description: '适用于暂未开放 API 的外部站点或专栏：先按自定义格式规范校验并渲染成标准 Markdown/HTML，一键复制后打开目标后台发布并记录链接。',
    descriptionEn: 'For sites without API access: validates and formats content according to your spec, then hands off with one-click copy and receipt tracking.',
    template: {
      slug: 'custom-column',
      name: '自定义专栏',
      description: '规范化格式校验 + 人工交接渠道',
      deliveryProtocol: 'manual_handoff',
      deliveryConfig: {
        adminUrl: 'https://example.com/admin/new-post',
        handoffInstructions: '复制格式化后的 Markdown 正文与封面图，在后台粘贴发布后回填文章链接。'
      },
      formatSpec: {
        contentFormat: 'markdown',
        mediaModes: ['text', 'images', 'video', 'mixed'],
        title: { required: true, minLength: 1, maxLength: 120 },
        body: { required: true, minLength: 10, maxLength: 100_000 },
        cover: { required: false, aspectRatioHint: '16:9' },
        tags: { required: false, maxCount: 10 },
        customFields: [
          {
            key: 'summary',
            label: '导语 / 摘要',
            type: 'textarea',
            required: false,
            maxLength: 300
          }
        ],
        outputTemplate: '# {{title}}\n\n> {{fields.summary}}\n\n{{body}}\n\n{{tags_hash}}'
      }
    }
  }
];
