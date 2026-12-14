import type { ChannelPlatform } from '@maxsocial/shared';

import { canonicalDigest } from '../creator-projects/creator-contract.js';

export type ManagedCreatorBrief = {
  topic: string;
  objective: string;
  audience: string;
  coreArgument: string;
  angle: string;
  outline: string[];
  platforms: ChannelPlatform[];
  language: string;
};

export type ReleaseVideoContext = {
  title?: string;
  narration?: string[];
  sources?: string[];
};

export type PlatformCopyStyleOption = {
  styleId: 'hook' | 'direct' | 'conversational';
  styleLabel: string;
  title: string;
  body: string;
};

const topicTagRules: Array<{ pattern: RegExp; zh: string; en: string }> = [
  { pattern: /美联储|Fed\b|FOMC/iu, zh: '#美联储', en: '#Fed' },
  { pattern: /加息|利率|rate hike/iu, zh: '#加息', en: '#InterestRates' },
  { pattern: /降息|rate cut/iu, zh: '#降息', en: '#RateCut' },
  { pattern: /纳指|纳斯达克|Nasdaq/iu, zh: '#纳指', en: '#Nasdaq' },
  { pattern: /标普|S&P/iu, zh: '#标普500', en: '#SP500' },
  { pattern: /科技股|Tech stock/iu, zh: '#科技股', en: '#TechStocks' },
  { pattern: /美股|US stock/iu, zh: '#美股', en: '#USStocks' },
  { pattern: /美债|收益率|Treasury|bond yield/iu, zh: '#美债收益率', en: '#BondYields' },
  { pattern: /估值|市盈率|P\/E|valuation/iu, zh: '#估值逻辑', en: '#Valuation' },
  { pattern: /通胀|CPI|inflation/iu, zh: '#通胀', en: '#Inflation' },
  { pattern: /财经|金融|投资|理财|宏观|股市|经济/iu, zh: '#财经解读', en: '#Finance' },
  { pattern: /芯片|半导体|GPU|算力|英伟达|NVIDIA|Apple|苹果/iu, zh: '#芯片科技', en: '#TechHardware' },
  { pattern: /大模型|LLM|GPT|Claude|Gemini|AI|人工智能/iu, zh: '#AI前沿', en: '#AI' },
  { pattern: /Agent|智能体|工作流|自动化/iu, zh: '#AI工作流', en: '#AIAgents' },
  { pattern: /开源|GitHub|代码|编程|开发/iu, zh: '#开源项目', en: '#OpenSource' },
  { pattern: /运镜|分镜|提示词|剪辑|宣传片|短视频|视频制作/iu, zh: '#视频创作', en: '#VideoCreation' },
  { pattern: /海报|设计|排版|配色|UI/iu, zh: '#视觉设计', en: '#Design' },
  { pattern: /商业|品牌|增长|出海|运营|营销/iu, zh: '#商业洞察', en: '#Business' },
  { pattern: /效率|工具|神器|软件/iu, zh: '#效率工具', en: '#Productivity' }
];

function buildTopicTags(
  brief: ManagedCreatorBrief,
  videoContext: ReleaseVideoContext | undefined,
  platform: ChannelPlatform,
  chinese: boolean
) {
  if (platform === 'telegram') return '';
  const sourceText = [
    videoContext?.title ?? '',
    brief.topic,
    brief.coreArgument,
    brief.angle,
    ...(videoContext?.narration ?? []).slice(0, 4),
    ...brief.outline.slice(0, 3)
  ].join(' ');

  const matched: string[] = [];
  if (platform === 'youtube') {
    matched.push('#Shorts');
  }
  for (const rule of topicTagRules) {
    if (rule.pattern.test(sourceText)) {
      const tag = chinese ? rule.zh : rule.en;
      if (!matched.includes(tag)) matched.push(tag);
    }
  }

  // Fallback: extract concise topic phrase from title if no domain rules matched
  if (matched.length < (platform === 'youtube' ? 2 : 1)) {
    const raw = ((videoContext?.title ?? '').trim() || brief.topic.trim())
      .replace(/^帮我(制作|做|写|生成)(一期|一个|一条)?/u, '')
      .replace(/[：:｜|，,。！？!?\s]+/gu, ' ')
      .trim();
    const firstChunk = raw.split(' ').find((part) => part.length >= 2 && part.length <= 10);
    if (firstChunk) {
      matched.push(`#${firstChunk}`);
    }
    matched.push(chinese ? '#深度解读' : '#Insights');
  }

  const maxTags = platform === 'x' ? 2 : platform === 'xiaohongshu' ? 4 : 3;
  return matched.slice(0, maxTags).join(' ');
}

export function buildPlatformCopyStyles(
  brief: ManagedCreatorBrief,
  platform: ChannelPlatform,
  videoContext?: ReleaseVideoContext
): PlatformCopyStyleOption[] {
  const chinese = brief.language.toLowerCase().startsWith('zh');
  const narration = (videoContext?.narration ?? []).map((line) => line.trim()).filter(Boolean);
  const rawTitle = (videoContext?.title ?? '').trim() || brief.topic.trim();
  const audience = brief.audience.trim();
  const primarySource = (videoContext?.sources ?? []).find((url) => /^https?:\/\//i.test(url));
  const tags = buildTopicTags(brief, videoContext, platform, chinese);

  const hookLine = narration[0] ?? (brief.angle.trim() || rawTitle);
  const middleLines = narration.slice(1, Math.max(2, narration.length - 1));
  const closingLine = narration.length > 1 ? narration[narration.length - 1] : brief.coreArgument.trim();
  const corePoints = (middleLines.length ? middleLines : brief.outline.map((item) => item.trim()).filter(Boolean)).slice(0, 3);
  const shortTitle = cleanShortClause(rawTitle, 14);

  if (platform === 'xiaohongshu') {
    const bullets = corePoints.map((line) => `· ${line}`).join('\n');
    return [
      {
        styleId: 'hook',
        styleLabel: chinese ? '痛点钩子风' : 'Hook-first',
        title: truncateTitle(chinese ? `${shortTitle}｜核心拆解` : shortTitle, platform),
        body: [
          hookLine,
          bullets,
          closingLine,
          chinese ? '建议先收藏，回头再看一遍会更清晰👇' : 'Save this for quick reference.',
          tags
        ].filter(Boolean).join('\n\n')
      },
      {
        styleId: 'direct',
        styleLabel: chinese ? '干货清单风' : 'Checklist',
        title: truncateTitle(chinese ? `要点速览｜${shortTitle}` : shortTitle, platform),
        body: [
          chinese ? `整理了 3 个关键要点：` : '3 key takeaways:',
          corePoints.map((line, i) => `${i + 1}️⃣ ${line}`).join('\n'),
          primarySource ? (chinese ? `参考链接：${primarySource}` : `Link: ${primarySource}`) : '',
          chinese ? '关于这个话题你怎么看？评论区聊聊～' : 'What is your take? Share in the comments.',
          tags
        ].filter(Boolean).join('\n\n')
      },
      {
        styleId: 'conversational',
        styleLabel: chinese ? '观点分享风' : 'Personal share',
        title: truncateTitle(chinese ? `一分钟看懂｜${shortTitle}` : `Quick breakdown: ${shortTitle}`, platform),
        body: [
          chinese ? `很多人第一反应容易看偏：${hookLine}` : `Easy to miss at first glance: ${hookLine}`,
          corePoints.join(chinese ? '\n' : ' '),
          closingLine,
          tags
        ].filter(Boolean).join('\n\n')
      }
    ];
  }

  if (platform === 'douyin' || platform === 'tiktok' || platform === 'wechat_channels') {
    const punchyLine = corePoints[0] ?? closingLine;
    return [
      {
        styleId: 'hook',
        styleLabel: chinese ? '痛点钩子风' : 'Hook-first',
        title: truncateTitle(narration[0] && narration[0].length <= 30 ? narration[0] : rawTitle, platform),
        body: [
          hookLine,
          punchyLine,
          chinese ? '你怎么看这个逻辑？评论区聊聊' : 'What do you think? Drop a comment.',
          tags
        ].filter(Boolean).join('\n')
      },
      {
        styleId: 'direct',
        styleLabel: chinese ? '干货直给风' : 'Direct',
        title: truncateTitle(rawTitle, platform),
        body: [
          corePoints.slice(0, 2).join(chinese ? ' ' : ' '),
          closingLine,
          tags
        ].filter(Boolean).join('\n')
      },
      {
        styleId: 'conversational',
        styleLabel: chinese ? '口语解读风' : 'Conversational',
        title: truncateTitle(chinese ? `20秒看懂：${shortTitle}` : `In 20s: ${shortTitle}`, platform),
        body: [
          chinese ? `刷到这条先别划走，${punchyLine}` : `Don't scroll past: ${punchyLine}`,
          closingLine,
          tags
        ].filter(Boolean).join('\n')
      }
    ];
  }

  if (platform === 'youtube') {
    const bulletBlock = corePoints.map((line, i) => `${i + 1}. ${line}`).join('\n');
    return [
      {
        styleId: 'hook',
        styleLabel: chinese ? '痛点钩子风' : 'Hook-first',
        title: truncateTitle(narration[0] && narration[0].length <= 42 ? narration[0] : rawTitle, platform),
        body: [
          hookLine,
          chinese ? `【本期看点】\n${bulletBlock}` : `What you'll see:\n${bulletBlock}`,
          primarySource ? (chinese ? `参考资料：${primarySource}` : `Reference: ${primarySource}`) : '',
          chinese ? '如果对你有帮助，欢迎点赞订阅，评论区聊聊你的看法。' : 'Like & subscribe if this helped—share your thoughts in the comments.',
          tags
        ].filter(Boolean).join('\n\n')
      },
      {
        styleId: 'direct',
        styleLabel: chinese ? '搜索直给风' : 'Search-friendly',
        title: truncateTitle(rawTitle, platform),
        body: [
          chinese ? `本期用 20 秒带你快速了解：${rawTitle}` : `Quick walkthrough: ${rawTitle}`,
          chinese ? `【本期看点】\n${bulletBlock}` : `Highlights:\n${bulletBlock}`,
          closingLine,
          primarySource ? (chinese ? `相关链接：${primarySource}` : `Link: ${primarySource}`) : '',
          tags
        ].filter(Boolean).join('\n\n')
      },
      {
        styleId: 'conversational',
        styleLabel: chinese ? '口语分享风' : 'Conversational',
        title: truncateTitle(chinese ? `核心拆解｜${rawTitle}` : `Breakdown: ${rawTitle}`, platform),
        body: [
          chinese ? `这期用最直白的方式把核心逻辑讲清楚：` : `Here is the clearest breakdown:`,
          [hookLine, ...corePoints, closingLine].filter(Boolean).join(chinese ? '' : ' '),
          primarySource ? (chinese ? `延伸阅读：${primarySource}` : `Read more: ${primarySource}`) : '',
          tags
        ].filter(Boolean).join('\n\n')
      }
    ];
  }

  if (platform === 'bilibili') {
    const bulletBlock = corePoints.map((line, i) => `• ${i + 1}. ${line}`).join('\n');
    return [
      {
        styleId: 'hook',
        styleLabel: chinese ? '痛点钩子风' : 'Hook-first',
        title: truncateTitle(chinese ? `【深度拆解】${narration[0] ?? rawTitle}` : rawTitle, platform),
        body: [
          hookLine,
          bulletBlock,
          primarySource ? (chinese ? `相关资料：${primarySource}` : `Link: ${primarySource}`) : '',
          chinese ? '觉得有启发别忘了三连支持，评论区一起讨论！' : 'Support & share your thoughts below!',
          tags
        ].filter(Boolean).join('\n\n')
      },
      {
        styleId: 'direct',
        styleLabel: chinese ? '干货速览风' : 'Summary',
        title: truncateTitle(chinese ? `【要点】${rawTitle}` : rawTitle, platform),
        body: [
          chinese ? `本期要点：` : 'Highlights:',
          bulletBlock,
          closingLine,
          primarySource ? (chinese ? `参考链接：${primarySource}` : `Reference: ${primarySource}`) : '',
          tags
        ].filter(Boolean).join('\n\n')
      },
      {
        styleId: 'conversational',
        styleLabel: chinese ? '口语分享风' : 'Conversational',
        title: truncateTitle(chinese ? `一分钟看懂｜${shortTitle}` : rawTitle, platform),
        body: [
          chinese ? `这期直接把最核心的结论拆给你看：` : 'Here is the core takeaway:',
          [...corePoints, closingLine].filter(Boolean).join('\n'),
          tags
        ].filter(Boolean).join('\n\n')
      }
    ];
  }

  if (platform === 'x') {
    const compact = (text: string) => Array.from(text).slice(0, chinese ? 130 : 250).join('');
    const joinedPoints = corePoints.slice(0, 2).map((line) => line.replace(/[。！？.!?；;]+$/u, '')).join(chinese ? '；' : '; ');
    return [
      {
        styleId: 'hook',
        styleLabel: chinese ? '痛点钩子风' : 'Hook-first',
        title: truncateTitle(rawTitle, platform),
        body: compact([hookLine, corePoints[0] ?? '', primarySource ?? '', tags].filter(Boolean).join(' '))
      },
      {
        styleId: 'direct',
        styleLabel: chinese ? '精炼速览风' : 'Concise',
        title: truncateTitle(rawTitle, platform),
        body: compact([rawTitle, joinedPoints, primarySource ?? '', tags].filter(Boolean).join(' '))
      },
      {
        styleId: 'conversational',
        styleLabel: chinese ? '口语推荐风' : 'Casual',
        title: truncateTitle(rawTitle, platform),
        body: compact([closingLine, primarySource ?? '', tags].filter(Boolean).join(' '))
      }
    ];
  }

  if (platform === 'telegram') {
    const bulletBlock = corePoints.map((line) => `- ${line}`).join('\n');
    return [
      {
        styleId: 'hook',
        styleLabel: chinese ? '痛点速报风' : 'Brief',
        title: truncateTitle(rawTitle, platform),
        body: [hookLine, bulletBlock, primarySource ? (chinese ? `链接：${primarySource}` : `Link: ${primarySource}`) : ''].filter(Boolean).join('\n\n')
      },
      {
        styleId: 'direct',
        styleLabel: chinese ? '频道要点风' : 'Highlights',
        title: truncateTitle(rawTitle, platform),
        body: [rawTitle, bulletBlock, closingLine, primarySource ?? ''].filter(Boolean).join('\n\n')
      },
      {
        styleId: 'conversational',
        styleLabel: chinese ? '口语分享风' : 'Casual',
        title: truncateTitle(rawTitle, platform),
        body: [chinese ? `分享本期核心要点：` : 'Key highlights:', ...corePoints, primarySource ?? ''].filter(Boolean).join('\n\n')
      }
    ];
  }

  // Default / wechat_official & other platforms
  const bulletPoints = corePoints.map((line, index) => `${index + 1}. ${line}`);
  return [
    {
      styleId: 'hook',
      styleLabel: chinese ? '痛点钩子风' : 'Hook-first',
      title: truncateTitle(narration[0] && narration[0].length <= 36 ? narration[0] : rawTitle, platform),
      body: [
        hookLine,
        corePoints.join(chinese ? '' : ' '),
        closingLine,
        audience ? (chinese ? `适合人群：${audience}` : `Audience: ${audience}`) : '',
        primarySource ? (chinese ? `参考链接：${primarySource}` : `Reference: ${primarySource}`) : '',
        tags
      ].filter(Boolean).join('\n\n')
    },
    {
      styleId: 'direct',
      styleLabel: chinese ? '干货直给风' : 'Direct value',
      title: truncateTitle(rawTitle, platform),
      body: [
        chinese ? `核心亮点：${rawTitle}` : `Key takeaway: ${rawTitle}`,
        bulletPoints.join('\n'),
        closingLine,
        primarySource ? (chinese ? `官方地址：${primarySource}` : `Official site: ${primarySource}`) : '',
        tags
      ].filter(Boolean).join('\n\n')
    },
    {
      styleId: 'conversational',
      styleLabel: chinese ? '口语分享风' : 'Conversational',
      title: truncateTitle(chinese ? `实操分享｜${rawTitle}` : `Worth trying: ${rawTitle}`, platform),
      body: [
        chinese ? `最近整理了一套很省心的做法：${hookLine}` : `A smoother way lately: ${hookLine}`,
        corePoints.join(chinese ? '\n' : ' '),
        closingLine,
        primarySource ? (chinese ? `直达链接：${primarySource}` : `Link: ${primarySource}`) : '',
        tags
      ].filter(Boolean).join('\n\n')
    }
  ];
}

function isToolVisualShortVideoBrief(brief: ManagedCreatorBrief): boolean {
  const combined = `${brief.topic}\n${brief.angle}\n${brief.coreArgument}\n${brief.objective}`;
  return /工具库[「「]?(?:动作复刻|角色替换|2K\s*超分)|(?:动作复刻|角色替换|2K\s*超分)作品\s*·/u.test(combined);
}

function buildVisualShortVideoDraft(brief: ManagedCreatorBrief, platform: ChannelPlatform, variationIndex = 0) {
  const isGlobal = platform === 'tiktok' || platform === 'youtube' || platform === 'instagram' || platform === 'facebook' || platform === 'x';
  const rawTopic = brief.topic.trim();
  const isDefaultTopic = /^(?:动作复刻|角色替换|2K\s*超分)作品(?:\s*·.*)?$/u.test(rawTopic);
  const cleanUserTopic = isDefaultTopic ? '' : cleanShortClause(rawTopic, isGlobal ? 50 : 20);

  const rawObjective = brief.objective.trim();
  const isDefaultObjective = !rawObjective || /工具库|发布.*生成的成片|进入审片/u.test(rawObjective);
  const cleanUserDesc = isDefaultObjective ? '' : cleanShortClause(rawObjective, isGlobal ? 80 : 36);

  if (isGlobal) {
    const presets = [
      { title: 'Main character energy ✨', line: 'On repeat all day ✨', tags: '#fyp #vibes #aesthetic #ootd #foryou' },
      { title: 'Effortless vibe check ✨', line: 'Tell me this look isn’t a 10/10.', tags: '#fyp #style #aesthetic #trending #shorts' },
      { title: 'POV: good lighting hits', line: 'Keeping it simple today ✨', tags: '#pov #vibes #daily #aesthetic #fyp' },
      { title: 'Caught the vibe 🎞️', line: 'Save this for your next inspo.', tags: '#aesthetic #inspo #ootd #vibes #fyp' }
    ];
    const pick = presets[Math.abs(variationIndex) % presets.length]!;
    const title = truncateTitle(cleanUserTopic || pick.title, platform);
    const line = cleanUserDesc || pick.line;
    const tags = platform === 'youtube' ? '#shorts #vibes #aesthetic #ootd' : pick.tags;
    return { platform, title, body: `${line}\n\n${tags}` };
  }

  const cnPresets = [
    { title: '今日份氛围感拉满✨', line: '这一帧的氛围感直接拉满 ✨', tags: '#氛围感 #日常记录 #今日穿搭 #高清' },
    { title: '这个状态我能看一整天', line: '随手一拍都是大片质感 ✨', tags: '#氛围感 #颜值 #日常分享 #心动瞬间' },
    { title: '松弛感拿捏住了✨', line: '越简单越耐看，今日份开心存档。', tags: '#松弛感 #今日穿搭 #日常vlog #氛围感' },
    { title: '光影刚好的这一刻🎞️', line: '把好看的瞬间留给今天 ✨', tags: '#光影氛围 #颜值 #高级感 #日常分享' }
  ];
  const pick = cnPresets[Math.abs(variationIndex) % cnPresets.length]!;
  const title = truncateTitle(cleanUserTopic || pick.title, platform);
  const line = cleanUserDesc || pick.line;
  const tags = platform === 'xiaohongshu'
    ? '#氛围感 #日常分享 #今日穿搭 #质感大片'
    : pick.tags;
  return { platform, title, body: `${line}\n\n${tags}` };
}

export function createManagedPlatformDraft(
  brief: ManagedCreatorBrief,
  platform: ChannelPlatform,
  videoContext?: ReleaseVideoContext,
  variationIndex = 0
) {
  if (videoContext?.title || videoContext?.narration?.length) {
    const styles = buildPlatformCopyStyles(brief, platform, videoContext);
    const primary = styles[1] ?? styles[0];
    return { platform, title: primary.title, body: primary.body };
  }
  if (isToolVisualShortVideoBrief(brief)) {
    return buildVisualShortVideoDraft(brief, platform, variationIndex);
  }
  const chinese = brief.language.toLowerCase().startsWith('zh');
  const title = truncateTitle(brief.topic, platform);
  const audience = brief.audience.trim();
  const sections = [
    brief.coreArgument,
    brief.angle,
    ...brief.outline,
    brief.objective,
    audience ? (chinese ? `适合 ${audience}。` : `For ${audience}.`) : ''
  ].map((item) => item.trim()).filter(Boolean);
  const tag = buildTopicTags(brief, undefined, platform, chinese);
  const fallback = chinese
    ? '这是一份基于已确认创作简报生成的平台初稿，请在发布前结合最终成片逐项校对标题、正文与平台要求。'
    : 'This platform draft comes from the confirmed creation brief. Review the title, copy, final media, and platform requirements before release.';
  let body = sections.join('\n\n');
  if (Array.from(body).length < 80) body = [body, fallback].filter(Boolean).join('\n\n');
  if (tag) body = [body, tag].filter(Boolean).join('\n\n');
  return { platform, title, body };
}

export function contentVersionContentDigest(version: { title: string; body: string }) {
  return canonicalDigest({ title: version.title, body: version.body });
}

export function contentVersionDependencyDigest(input: {
  contentRevisionId: string;
  platform: ChannelPlatform;
  fileVersionIds: string[];
}) {
  return canonicalDigest({
    contentRevisionId: input.contentRevisionId,
    platform: input.platform,
    fileVersionIds: [...new Set(input.fileVersionIds)].sort(),
    purpose: 'release_copy_review'
  });
}

function cleanShortClause(text: string, maxChars: number) {
  const firstClause = text.trim().split(/[，,。！？!?\n]/u)[0]?.trim() || text.trim();
  return Array.from(firstClause).slice(0, maxChars).join('').replace(/[：:｜|·—\-\s]+$/u, '');
}

function truncateTitle(topic: string, platform: ChannelPlatform) {
  const limit = platform === 'xiaohongshu' ? 20 : platform === 'youtube' ? 90 : platform === 'tiktok' ? 120 : 100;
  return Array.from(topic.trim()).slice(0, limit).join('');
}
