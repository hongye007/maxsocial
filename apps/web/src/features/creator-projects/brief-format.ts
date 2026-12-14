import { readRemotionTemplate } from '@maxsocial/shared';
import type { Brief, Revision } from './creator-api';

const formatLabels: Record<string, { zh: string; en: string }> = {
  video: { zh: '短视频', en: 'Short video' },
  image_post: { zh: '图文', en: 'Image post' },
  article: { zh: '长文', en: 'Article' },
  audio: { zh: '音频', en: 'Audio' },
  mixed: { zh: '综合内容', en: 'Mixed' }
};

const platformLabels: Record<string, { zh: string; en: string }> = {
  youtube: { zh: 'YouTube', en: 'YouTube' },
  tiktok: { zh: 'TikTok', en: 'TikTok' },
  douyin: { zh: '抖音', en: 'Douyin' },
  xiaohongshu: { zh: '小红书', en: 'Xiaohongshu' },
  bilibili: { zh: 'Bilibili', en: 'Bilibili' },
  x: { zh: 'X', en: 'X' },
  instagram: { zh: 'Instagram', en: 'Instagram' },
  wechat: { zh: '公众号', en: 'WeChat' },
  linkedin: { zh: 'LinkedIn', en: 'LinkedIn' }
};

export function formatBriefContentType(format: string | undefined, zh: boolean) {
  if (!format) return zh ? '未指定' : 'Unspecified';
  const found = formatLabels[format];
  return found ? (zh ? found.zh : found.en) : format;
}

export function formatBriefLanguage(language: string | undefined, zh: boolean) {
  if (!language) return zh ? '未指定' : 'Unspecified';
  const lower = language.toLowerCase();
  if (lower.startsWith('zh')) return zh ? '简体中文' : 'Chinese (zh-CN)';
  if (lower.startsWith('en')) return zh ? '英文' : 'English';
  return language;
}

export function formatBriefPlatforms(platforms: readonly string[] | undefined, zh: boolean) {
  if (!platforms?.length) return '';
  return platforms
    .map(item => {
      const found = platformLabels[item.toLowerCase()];
      return found ? (zh ? found.zh : found.en) : item;
    })
    .join(' · ');
}

export function describeRevisionRoute(revision: Revision | undefined, zh: boolean) {
  const selection = revision?.skillSelection;
  if (!selection) return null;
  const skill = selection.creativeSkill;
  if (skill) {
    const modeLabel = skill.mode === 'open'
      ? (zh ? '开放模式' : 'Open mode')
      : (zh ? '受限模式' : 'Constrained mode');
    return {
      kind: 'skill' as const,
      routeLabel: zh ? `定制 Skill · MaxSocial Motion（${modeLabel}）` : `Custom Skill · MaxSocial Motion (${modeLabel})`,
      styleName: skill.style?.name || skill.theme?.name || (zh ? '定制视觉主题' : 'Custom theme'),
      styleDescription: skill.style?.description || skill.theme?.description || '',
      reason: skill.reason || '',
      themeName: skill.theme?.name || '',
      themeColors: skill.theme?.color
        ? [skill.theme.color.ground, skill.theme.color.paper, skill.theme.color.ink, skill.theme.color.accent]
            .filter((value): value is string => Boolean(value))
        : [],
      paceLabel: skill.theme?.pace?.holdSeconds && skill.theme?.pace?.enterSeconds
        ? (zh
          ? `镜头停顿 ${skill.theme.pace.holdSeconds}s · 入场 ${skill.theme.pace.enterSeconds}s`
          : `Hold ${skill.theme.pace.holdSeconds}s · Enter ${skill.theme.pace.enterSeconds}s`)
        : ''
    };
  }
  if (selection.templateId) {
    const tpl = readRemotionTemplate(selection.templateId, selection.templateVersion);
    const name = tpl ? (zh ? tpl.name : tpl.nameEn ?? tpl.name) : selection.templateId;
    return {
      kind: 'template' as const,
      routeLabel: zh ? `标准模板 · ${name}` : `Template · ${name}`,
      styleName: name,
      styleDescription: '',
      reason: '',
      themeName: '',
      themeColors: [] as string[],
      paceLabel: ''
    };
  }
  if (selection.graphic) {
    const graphicStyleNames: Record<string, { zh: string; en: string }> = {
      'warm-editorial': { zh: '暖色杂志图文', en: 'Warm Editorial' },
      'indigo-editorial': { zh: '靛蓝编辑图文', en: 'Indigo Editorial' },
      'clean-editorial': { zh: '极简白底图文', en: 'Clean Editorial' }
    };
    const styleCopy = graphicStyleNames[selection.graphic.style];
    return {
      kind: 'graphic' as const,
      routeLabel: zh ? `图文排版 · ${selection.graphic.pages.length} 页` : `Graphic layout · ${selection.graphic.pages.length} pages`,
      styleName: styleCopy ? (zh ? styleCopy.zh : styleCopy.en) : (selection.graphic.pages[0]?.title || (zh ? '图文方案' : 'Graphic layout')),
      styleDescription: '',
      reason: '',
      themeName: '',
      themeColors: [] as string[],
      paceLabel: ''
    };
  }
  return null;
}

export function briefSummarySnippet(brief: Brief, revision: Revision | undefined) {
  const topic = brief.topic?.trim() ?? '';
  const strategy = [brief.objective, brief.coreArgument, brief.angle]
    .map(value => value?.trim() ?? '')
    .find(value => Boolean(value) && value !== topic);
  if (strategy) return strategy;
  const skillDesc = revision?.skillSelection?.creativeSkill?.style?.description?.trim();
  if (skillDesc && skillDesc !== topic) return skillDesc;
  return '';
}

export function formatShortTimestamp(value: string | null | undefined, locale: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}
