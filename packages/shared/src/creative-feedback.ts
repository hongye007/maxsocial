import { z } from 'zod';

/**
 * Review feedback taxonomy shared by human change requests, editorial review findings and script checks.
 * The workspace profile counts recurring categories so the writer can pre-empt them.
 */
export const creativeFeedbackCategories = {
  opening: { zh: '开场不抓人', en: 'Weak opening', guidance: 'Open within three seconds with the viewer’s moment or a visible result; keep the hook under 20 Chinese characters.',
    pattern: /开场|开头|钩子|前\s*[三3]\s*秒|不抓人|hook|opening|intro/iu },
  pacing: { zh: '节奏拖沓', en: 'Slow pacing', guidance: 'Alternate short information beats with longer demonstrations and cut at narration turns; avoid holds longer than seven seconds.',
    pattern: /节奏|太慢|拖沓|拖了|冗长|太长|删减|pacing|too slow|too long|drag/iu },
  overlap: { zh: '字幕或高亮遮挡', en: 'Captions or highlights cover content', guidance: 'Keep captions and highlight labels off the subject being explained; prefer close-ups that leave room for captions.',
    pattern: /遮挡|挡住|盖住|压住|字幕.*(?:大|小|位置)|overlap|cover(?:s|ed)? the|blocked/iu },
  material: { zh: '画面与口播不对应', en: 'Visuals do not match narration', guidance: 'Pair every narration line with a visual showing that exact action or result; replace generic or repeated shots.',
    pattern: /画面不对|素材|不对应|对不上|无关|换.*(?:图|画面|截图)|material|footage|visual(?:s)? (?:do|does)n'?t/iu },
  script: { zh: '文案像讲解或空泛', en: 'Script reads like a tour or filler', guidance: 'Speak to one concrete viewer, sell one promise, and drop navigation phrasing, disclaimers and filler.',
    pattern: /文案|口播|说法|语气|像讲解|像介绍|太官方|空泛|script|wording|tone/iu },
  audio: { zh: '声音或配音问题', en: 'Audio or voice issues', guidance: 'Keep music under the voice and sound effects sparse; check voice pace and pronunciation.',
    pattern: /声音|音乐|音效|配音|太吵|音量|发音|audio|music|voice|sound/iu },
  motion: { zh: '动效不清楚或多余', en: 'Unclear or excessive motion', guidance: 'Use one purposeful motion per beat that points at the real target; drop decorative movement.',
    pattern: /动效|动画|高亮|圈|指向|晃|motion|animation|highlight/iu }
} as const;
export type CreativeFeedbackCategory = keyof typeof creativeFeedbackCategories;
export const creativeFeedbackCategoryIds = Object.keys(creativeFeedbackCategories) as CreativeFeedbackCategory[];

/** Free-text change requests are classified by keyword; unmatched notes stay uncategorized. */
export function classifyFeedback(text: string): CreativeFeedbackCategory[] {
  return creativeFeedbackCategoryIds.filter(id => creativeFeedbackCategories[id].pattern.test(text));
}

const editorialMap: Record<string, CreativeFeedbackCategory> = { material_gap: 'material', motion_gap: 'motion', static_hold: 'pacing' };
const draftMap: Record<string, CreativeFeedbackCategory> = {
  over_budget: 'pacing', hook_too_long: 'opening', hook_not_personal: 'opening', reported_speech: 'script', disclaimer_in_narration: 'script',
  filler: 'script', tour_phrasing: 'script', enumeration: 'script'
};
export type CreativeFeedbackEntry =
  | { source: 'human'; text: string; at: string }
  | { source: 'editorial'; category: string; at: string }
  | { source: 'script_check'; code: string; at: string };

export const creativeFeedbackProfileSchema = z.object({
  windowDays: z.number().int().positive(),
  reviewed: z.object({ human: z.number().int().min(0), editorial: z.number().int().min(0), scriptChecks: z.number().int().min(0) }).strict(),
  categories: z.array(z.object({
    id: z.enum(creativeFeedbackCategoryIds as [CreativeFeedbackCategory, ...CreativeFeedbackCategory[]]),
    label: z.string(), guidance: z.string(), count: z.number().int().positive(), human: z.number().int().min(0), examples: z.array(z.string().max(160)).max(3)
  }).strict()).max(7)
}).strict();
export type CreativeFeedbackProfile = z.infer<typeof creativeFeedbackProfileSchema>;

/** Human requests weigh three times an automated finding; examples come from human notes only. */
export function buildCreativeFeedbackProfile(entries: readonly CreativeFeedbackEntry[], options: { windowDays: number; language: 'zh' | 'en' }): CreativeFeedbackProfile {
  const tally = new Map<CreativeFeedbackCategory, { score: number; count: number; human: number; examples: string[] }>();
  const add = (id: CreativeFeedbackCategory | undefined, weight: number, example?: string) => {
    if (!id) return;
    const row = tally.get(id) ?? { score: 0, count: 0, human: 0, examples: [] };
    row.score += weight; row.count += 1;
    if (example) { row.human += 1; if (row.examples.length < 3) row.examples.push(example.replace(/\s+/gu, ' ').trim().slice(0, 160)); }
    tally.set(id, row);
  };
  let human = 0, editorial = 0, scriptChecks = 0;
  for (const entry of entries) {
    if (entry.source === 'human') { human += 1; for (const id of classifyFeedback(entry.text)) add(id, 3, entry.text); }
    else if (entry.source === 'editorial') { editorial += 1; add(editorialMap[entry.category], 1); }
    else { scriptChecks += 1; add(draftMap[entry.code], 1); }
  }
  const categories = [...tally.entries()].sort((a, b) => b[1].score - a[1].score || b[1].count - a[1].count).map(([id, row]) => ({
    id, label: creativeFeedbackCategories[id][options.language], guidance: creativeFeedbackCategories[id].guidance,
    count: row.count, human: row.human, examples: row.examples
  }));
  return { windowDays: options.windowDays, reviewed: { human, editorial, scriptChecks }, categories };
}

/** Compact writer context: only categories seen at least twice, or once from a human. */
export function creativeFeedbackFocus(profile: CreativeFeedbackProfile) {
  return profile.categories.filter(category => category.human > 0 || category.count >= 2).slice(0, 4)
    .map(({ id, label, guidance, count }) => ({ id, label, guidance, count }));
}
