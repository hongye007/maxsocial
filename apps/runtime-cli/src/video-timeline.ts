import type { OfficialImage } from './video-materials.js';
import { githubResearchTarget, type MotionBeat, type RemotionInput } from '@maxsocial/shared';

type Timing = { start: number; end: number };
export type Caption = { text: string; startMs: number; endMs: number; timestampMs: null; confidence: null; section: number;
  words?: Array<{ text: string; startMs: number }> };

/** Reading pace for on-screen text when there is no voiceover. */
export const readingPace = {
  // charsPerSecond is the comfortable default; maxCharsPerSecond is the fastest a target duration may compress to.
  zh: { charsPerSecond: 6.5, maxCharsPerSecond: 8 }, en: { charsPerSecond: 16, maxCharsPerSecond: 20 },
  pauseSeconds: .12, sectionGapSeconds: .35, minimumSectionSeconds: 1.5, leadInSeconds: .3, tailSeconds: .6,
  // A target may slow the default pace by at most this factor, so short scripts are not padded into dead air.
  maxStretch: 1.5
} as const;
const pausePattern = /[。！？；.!?，,、：:]/u;

/**
 * Character timing in the same shape as provider voice timestamps, paced for reading instead of speech,
 * so silent productions reuse caption chunking and shot timing unchanged.
 * With targetSeconds the sections are scaled toward the target; readability floors win over the target.
 */
export function readingTiming(sections: readonly string[], language: 'zh' | 'en', targetSeconds?: number) {
  const pace = readingPace[language];
  const weights = sections.map(section => Array.from(section).map(char =>
    1 / pace.charsPerSecond + (pausePattern.test(char) ? readingPace.pauseSeconds : 0)));
  const natural = weights.map(items => items.reduce((sum, value) => sum + value, 0));
  const floors = sections.map(section => Math.max(readingPace.minimumSectionSeconds, Array.from(section).length / pace.maxCharsPerSecond));
  const overhead = readingPace.leadInSeconds + readingPace.tailSeconds + readingPace.sectionGapSeconds * Math.max(0, sections.length - 1);
  const totalNatural = natural.reduce((sum, value) => sum + value, 0);
  const scale = targetSeconds && targetSeconds > overhead && totalNatural > 0
    ? Math.min(readingPace.maxStretch, (targetSeconds - overhead) / totalNatural) : 1;
  const timing: Timing[] = [];
  let clock = readingPace.leadInSeconds;
  for (const [index, items] of weights.entries()) {
    const sectionSeconds = Math.max(floors[index], natural[index] * scale);
    const factor = natural[index] > 0 ? sectionSeconds / natural[index] : 0;
    for (const weight of items) {
      const length = weight * factor;
      timing.push({ start: clock, end: clock + length });
      clock += length;
    }
    if (index < sections.length - 1) {
      // The two separator characters of remotionNarration() carry the gap between sections.
      timing.push({ start: clock, end: clock + readingPace.sectionGapSeconds / 2 },
        { start: clock + readingPace.sectionGapSeconds / 2, end: clock + readingPace.sectionGapSeconds });
      clock += readingPace.sectionGapSeconds;
    }
  }
  return { timing, duration: Number((clock + readingPace.tailSeconds).toFixed(3)) };
}

export function timedCaptions(narration: readonly string[], timing: readonly Timing[], audioDuration: number, highlight = false) {
  const captions: Caption[] = [];
  const starts: number[] = [];
  const toMs = (value: number) => Math.round(value * 1000);
  let offset = 0;
  for (const [section, spoken] of narration.entries()) {
    const chars = Array.from(spoken);
    starts.push(timing[offset]?.start ?? NaN);
    const words = [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(spoken)].map(item => item.segment);
    let text = '';
    let cursor = offset;
    let from = offset;
    function flush() {
      const first = timing[from], last = timing[cursor - 1];
      if (text.trim() && first && last && last.end > first.start) {
        const leading = Array.from(text).length - Array.from(text.trimStart()).length;
        // Strip trailing weak punctuation (commas, enumeration commas, periods, semicolons) at the data layer
        // so every caption renderer (built-in or custom) stays crisp like top Douyin creators; keep ? and !.
        const trimmed = text.trim();
        const cleaned = trimmed.replace(/[，,、。；;]+$/u, '') || trimmed;
        const cleanedChars = Array.from(cleaned);
        captions.push({ text: cleaned, startMs: toMs(first.start), endMs: toMs(last.end), timestampMs: null, confidence: null, section,
          ...(highlight ? { words: cleanedChars.map((letter, index) =>
            ({ text: letter, startMs: toMs(timing[from + leading + index].start) })) } : {}) });
      }
      text = '';
      from = cursor;
    }
    for (const word of words) {
      if (text.length > 0 && (text + word).length > 23) flush();
      text += word;
      cursor += Array.from(word).length;
      if (/[。！？；.!?]|[，,、]/u.test(word) && (/[。！？；.!?]/u.test(word) || text.length >= 8)) flush();
    }
    flush();
    offset += chars.length + (section === narration.length - 1 ? 0 : 2);
  }
  if (offset !== timing.length || starts.some(start => !Number.isFinite(start)) || !captions.length || captions[0].startMs > 1000 ||
    captions.at(-1)!.endMs > Math.round(audioDuration * 1000) + 100) throw Error('配音时间戳与已确认的口播不一致。');
  for (const [index, cue] of captions.entries()) {
    cue.endMs = Math.min(cue.endMs, captions[index + 1]?.startMs ?? toMs(audioDuration));
    if (cue.endMs <= cue.startMs) throw Error('字幕时间戳无有效显示区间。');
  }
  return { captions, starts };
}

function evidenceScore(text: string, image: OfficialImage) {
  const words = new Set([...new Intl.Segmenter('zh', { granularity: 'word' }).segment(text.toLowerCase())]
    .filter(item => item.isWordLike && item.segment.length >= 2).map(item => item.segment));
  const title = image.title.toLowerCase();
  const description = image.description.toLowerCase();
  return [...words].reduce((result, word) => result + (title.includes(word) ? 3 : description.includes(word) ? 1 : 0), 0);
}

function listIn(text: string) {
  const list = text.match(/(?:[:：]|同样的|包括|分别是|依次是)\s*([^。；;！？!?]{2,120})[。；;！？!?]?/u)?.[1];
  if (!list?.includes('、')) return [];
  const labels = list.split(/\s*[、，]\s*|和|以及/u).map(label => label.trim()).filter(Boolean);
  return labels.length >= 3 && labels.length <= 5 && labels.every(label => label.length <= 9) ? labels : [];
}

export function buildRemotionEpisode(plan: RemotionInput, timing: readonly Timing[], audioDuration: number,
  images: readonly OfficialImage[]) {
  const { captions, starts } = timedCaptions(plan.narration, timing, audioDuration, true);
  const openingEnd = starts[1] >= 4 && starts[1] <= 14 ? starts[1]
    : (captions.find(cue => cue.startMs >= 6000)?.startMs ?? 0) / 1000;
  const boundaries = [0, ...(openingEnd && audioDuration - openingEnd >= 1.2 ? [openingEnd] : [])];
  const recapWindows = new Map<number, number>();
  for (const cue of captions) {
    if (!/能力卡|概括|capabilities/i.test(cue.text) || !listIn(plan.narration[cue.section]).length) continue;
    const end = starts[cue.section + 1] ?? audioDuration;
    const start = cue.startMs / 1000;
    if (start >= openingEnd && end - start >= 2 && end - start <= 9) recapWindows.set(start, end);
  }
  for (const cue of captions.slice(1)) {
    const time = cue.startMs / 1000;
    const last = boundaries.at(-1)!;
    if (time < (recapWindows.get(last) ?? 0)) continue;
    const editorialBoundary = recapWindows.has(time) || (recapWindows.has(last) && time >= recapWindows.get(last)!);
    if (time > last && (editorialBoundary || time - last >= 3.1 ||
      (starts.includes(time) && time - last >= 1.6)) && audioDuration - time >= 1.2) {
      boundaries.push(time);
    }
  }
  let previous: string | undefined;
  const chapters = boundaries.map((start, index): StyleChapter => {
    const end = boundaries[index + 1] ?? audioDuration;
    const voices = captions.filter(cue => cue.endMs > start * 1000 && cue.startMs < end * 1000);
    const spoken = voices.map(cue => cue.text).join('');
    const section = voices[0]?.section ?? 0;
    const hint = plan.visual[section] ?? '';
    const score = (image: OfficialImage) => evidenceScore(spoken, image) * 4 +
      evidenceScore(hint, image) - (previous === image.url ? 6 : 0) + (image.media === 'video' ? 2 : 0);
    const ranked = [...images].sort((a, b) => score(b) - score(a));
    const selected = ranked[0];
    previous = selected?.url;
    const mediaItem = (image: OfficialImage) => image.media === 'video'
      ? { label: image.title, kind: 'video', path: image.path, mediaStart: 0, mediaEnd: image.duration }
      : { label: image.title, kind: 'image', path: image.path };
    const labels = index === 0 ? listIn(plan.narration[0]) : listIn(plan.narration[section]);
    let cardLabels = labels.length ? labels : index === 0 ? images.slice(0, 5).map(image => image.title) : [];
    const isRecap = recapWindows.has(start);
    const isFlow = index > 0 && !isRecap && /创建|检出|分派|组织成|流程|节点|暂停|重试|返工|pipeline|stage|step/i.test(spoken);
    const isPair = !isRecap && !isFlow && /方案|工作台|研发负责人|工程团队|团队掌控|开源|team|repository/i.test(spoken);
    if (isFlow) {
      // Visible labels are words actually voiced in this shot, ordered by their occurrence.
      cardLabels = [...spoken.matchAll(/Docker 沙箱|Main Bot|检出项目仓库|分派给不同角色|代码改动|\bPR\b|保存为 SOP|方案|实现|评审|测试|人工审批|节点状态|日志|产物|暂停|重试|返工/giu)]
        .map(match => match[0]).filter((label, position, all) => all.indexOf(label) === position).slice(0, 5);
    }
    const layout = index === 0 ? 'feature-grid' : isRecap ? 'cards' : isFlow && cardLabels.length >= 2 ? 'steps'
      : isPair ? 'split' : 'single';
    const visibleImages = layout === 'split' ? ranked.slice(0, 2) : selected && ['single', 'steps'].includes(layout) ? [selected] : [];
    const iconKeys = ['plan', 'test', 'review', 'check', 'flow'];
    const spokenSection = plan.narration[section];
    const preceding = plan.narration.slice(0, section).map(part => part + '\n\n').join('');
    const cards = (index === 0 || isRecap || layout === 'steps' ? cardLabels : []).map((label, i) => {
      const from = Math.max(0, spokenSection.indexOf(voices[0]?.text ?? ''));
      const offset = spokenSection.indexOf(label, from);
      const timed = offset < 0 ? undefined : timing[Array.from(preceding + spokenSection.slice(0, offset)).length]?.start;
      const at = timed ?? (start + (end - start) * (i + 1) / (cardLabels.length + 2));
      return { label, icon: iconKeys[i], at: Math.max(0, Math.min(end - start - .18, at - start)) };
    });
    return {
      id: 'scene-' + (index + 1), start, end, title: index === 0 ? plan.title : layout === 'cards' ? (plan.language === 'zh' ? '核心能力' : 'Capabilities') : selected?.title ?? voices[0]?.text ?? plan.title,
      summary: '', source: visibleImages.length ? (plan.language === 'zh' ? '官方界面 · GitHub README' : 'Official screenshots · GitHub README') : '',
      layout, cards, items: visibleImages.map(mediaItem), evidence: visibleImages.map(image => image.url),
      ...(layout === 'single' && visibleImages[0]?.media === 'video' ? { highlights: recordingHighlights(visibleImages[0], end - start) } : {})
    };
  });
  const episode = { title: plan.title, narration: 'assets/narration.mp3', captions, chapters };
  if (plan.template.id === 'trending-blue-grid-remotion') {
    return { ...episode, ...engineeringChapterPlan(plan, chapters, captions, images) };
  }
  return { ...episode, chapters: styleChapters(plan, chapters, captions, images) };
}

/** Click events from a real recording become timed highlight rings within the shot. */
export function recordingHighlights(recording: OfficialImage, length: number) {
  return (recording.events ?? []).filter(event => event.action === 'click' && event.target && event.at < length - .3)
    .slice(0, 4).map(event => ({ label: event.label.slice(0, 24) || '点击', at: Math.max(0, event.at - .25), target: event.target! }));
}

export type StyleChapter = {
  motions?: MotionBeat[];
  motionDiagram?:import('@maxsocial/shared').MotionDiagramNode[];
  motionGraphic?:import('@maxsocial/shared').MotionGraphic;
  motionRelay?:import('@maxsocial/shared').MotionRelayBoard;
  continuityId?:string;
  id: string; start: number; end: number; title: string; layout: string; source: string; summary: string;
  cards?: Array<{ label: string; at: number }>;
  evidence: string[];
  items: Array<{ label: string; at?: number; kind?: string; path?: string; detail?: string; value?: string; mediaStart?: number; mediaEnd?: number; aspectRatio?: number }>;
  eyebrow?: string;
  highlights?: Array<{ label: string; at: number; detail?: string; icon?: string; target?: { left: number; top: number; width: number; height: number } }>;
  story?: 'guided' | 'diagram';
  annotation?: { icon: string; label: string };
};

export function narrationAnchor(caption: Caption, phrase: string | undefined) {
  if (!phrase) return caption.startMs / 1000;
  const position = caption.text.indexOf(phrase);
  if (position < 0) return;
  const character = Array.from(caption.text.slice(0, position)).length;
  return (caption.words?.[character]?.startMs ?? caption.startMs) / 1000;
}

function engineeringChapterPlan(plan: RemotionInput, chapters: StyleChapter[], captions: Caption[], images: readonly OfficialImage[]) {
  const ranking = plan.ranking ?? [];
  const zh = plan.language === 'zh';
  const source = zh ? '官方界面 · GitHub README' : 'Official screenshots · GitHub README';
  function repositoryOf(image: OfficialImage | undefined) {
    return image?.url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\//i)?.[1].toLowerCase();
  }
  const [opening, ...body] = chapters;
  const assets = [...images].sort((a, b) => evidenceScore(plan.narration[0], b) - evidenceScore(plan.narration[0], a));
  const introImage = assets[0];
  const introItems = introImage ? [{ label: introImage.title, kind: 'image', path: introImage.path }] : [];
  const pivot = captions.find(cue => cue.startMs >= 4300 && cue.startMs / 1000 <= opening.end - 2)?.startMs;
  const split = !ranking.length && pivot !== undefined ? pivot / 1000 : null;
  const [name, detail] = plan.title.split(/[：:]/u, 2);
  const intro = {
    ...opening, title: name || plan.title, summary: detail ?? '',
    end: split ?? opening.end,
    layout: ranking.length >= 2 ? 'leaderboard' : 'steps',
    items: introItems, evidence: ranking.length >= 2 ? ranking.map(item => item.url) : introImage ? [introImage.url] : [],
    source: ranking.length >= 2 ? (zh ? '来源 · 项目已确认榜单' : 'Source · Approved ranking') : introImage ? source : '',
    highlights: split === null ? opening.cards ?? [] : []
  };
  const continued = split === null ? [] : [{
    ...intro, id: opening.id + '-evidence', start: split, end: opening.end, summary: '',
    title: detail || introImage?.title || plan.title,
    items: assets[1] ? [{ label: assets[1].title, kind: 'image', path: assets[1].path }] : introItems,
    evidence: assets[1] ? [assets[1].url] : intro.evidence,
    highlights: (opening.cards ?? []).filter(card => card.at >= split).map(card => ({ ...card, at: card.at - split }))
  }];
  const details = body.map(chapter => {
    const knownImage = images.find(image => image.url === chapter.evidence[0]);
    const repo = repositoryOf(knownImage);
    const rank = repo && ranking.find(item => githubResearchTarget(item.url)?.repository.toLowerCase() === 'https://github.com/' + repo)?.rank;
    const highlights = chapter.cards ?? [];
    return { ...chapter, layout: chapter.layout === 'cards' ? 'matrix' : chapter.layout,
      ...(rank ? { rank } : {}), highlights, source: repo ? source + ' / ' + repo : chapter.source };
  });
  return { language: plan.language, ...(ranking.length ? { ranking } : {}), chapters: [intro, ...continued, ...details] };
}

function styleChapters(plan: RemotionInput, chapters: StyleChapter[], captions: Caption[], images: readonly OfficialImage[]) {
  const comic = plan.template.id === 'comic-product-comparison';
  const zh = plan.language === 'zh';
  const summary = zh ? '流程示意' : 'Workflow illustration';
  const official = zh ? '官方界面 · GitHub README' : 'Official screenshots · GitHub README';
  const evidenceItem = (image: OfficialImage, at = 0) => ({ label: image.title, kind: 'image', path: image.path, at });
  const strip = (text: string) => text.trim().replace(/[。，、；！？,.!?;:：]+$/u, '');
  const [opening, ...body] = chapters;
  const ranked = [...images].sort((left, right) => evidenceScore(plan.narration[0], right) - evidenceScore(plan.narration[0], left));
  const assets = ranked.slice(0, 3);
  let openingScenes: StyleChapter[];
  const startCue = captions[0];
  const firstSectionCues = captions.filter(cue => cue.startMs / 1000 < opening.end);
  const pivot = firstSectionCues.find(cue => cue.startMs >= 4500 && cue.startMs / 1000 <= opening.end - 2);
  if (comic) {
    const cut = pivot ? pivot.startMs / 1000 : opening.end;
    const secondCue = firstSectionCues[1];
    openingScenes = [{ ...opening, end: cut, layout: 'comic-panel', title: strip(startCue.text),
      source: summary, items: [
        { label: strip(startCue.text), at: 0 },
        { label: zh ? '一次交付，多个环节' : 'One delivery, several steps', at: Math.min(1.1, cut * .25) },
        { label: zh ? '接下来' : 'Next', detail: strip(secondCue?.text ?? startCue.text), at: Math.min(secondCue?.startMs ? secondCue.startMs / 1000 : 1.6, cut * .65) }
      ] }];
    if (pivot) openingScenes.push({ ...opening, id: opening.id + '-evidence', start: cut, layout: 'comic-panel',
      title: plan.title.split(/[：:]/u, 1)[0] || plan.title, source: assets.length ? `${official} · ${summary}` : summary,
      items: [...(assets[0] ? [evidenceItem(assets[0])] : []), { label: strip(pivot.text), at: .8 },
        { label: zh ? '看流程' : 'See the workflow', detail: strip(pivot.text), at: 1.3 }], evidence: assets[0] ? [assets[0].url] : [] });
  } else {
    openingScenes = [{ ...opening, layout: 'cards', source: assets.length ? official : '', items: assets.map((image, i) => evidenceItem(image, i * .65)),
      evidence: assets.map(image => image.url) }];
  }
  return [...openingScenes, ...body.map((chapter): StyleChapter => {
    if (chapter.layout === 'cards' || (comic && chapter.layout === 'steps')) {
      return { ...chapter, layout: 'cards', title: chapter.layout === 'steps' ? (zh ? '流程节点' : 'Workflow steps') : chapter.title,
        source: summary, evidence: [], items: (chapter.cards ?? []).slice(0, 4).map((card, i) =>
          ({ label: card.label, value: String(i + 1).padStart(2, '0'), at: Math.min(card.at, chapter.end - chapter.start - .48) })) };
    }
    return { ...chapter, layout: chapter.layout === 'split' ? 'split' : 'single' };
  })];
}

const srtTime = (ms: number) => new Date(ms).toISOString().slice(11, 23).replace('.', ',');
export function remotionSrt(captions: readonly Caption[]) {
  return captions.map((cue, index) => `${index + 1}\n${srtTime(cue.startMs)} --> ${srtTime(cue.endMs)}\n${cue.text}\n`).join('\n');
}
