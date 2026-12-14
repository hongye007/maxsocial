import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { remotionInputSchema, type RemotionInput } from '@maxsocial/shared';
import type { AgentTask } from './runtime-client.js';
import type { RuntimeExecutionOptions } from './mock-executor.js';
import type { EditorialShots } from './video-editorial-repair.js';
import type { ShotMaterial } from './video-shot-materials.js';
import { narrationAnchor, type Caption, type StyleChapter } from './video-timeline.js';
import { executeLocalCliAgentTask } from './local-cli-agent-executor.js';

const box = z.object({ left: z.number().min(0).max(1), top: z.number().min(0).max(1), width: z.number().min(.08).max(1), height: z.number().min(.08).max(1) })
  .refine(value => value.left + value.width <= 1.001 && value.top + value.height <= 1.001);
export const layoutRepairs = z.object({ edits: z.array(z.object({
  first: z.number().int().min(0), last: z.number().int().min(0), title: z.string().min(1).max(40), reason: z.string().min(1).max(400),
  layout: z.string().min(1).max(40), items: z.array(z.object({ caption: z.number().int().min(0), phrase: z.string().min(1).max(100).optional(),
    label: z.string().min(1).max(24), detail: z.string().max(100).optional(), value: z.string().min(1).max(24).optional(),
    asset: z.string().max(300).optional(), target: box.optional() }).strict()).min(1).max(6)
}).strict()).min(1).max(30) }).strict();
type Decisions = z.infer<typeof layoutRepairs>;
type Command = (binary: string, args: string[], timeout: number) => Promise<unknown>;
const xml = (value: string) => value.replace(/[<>&"']/gu, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character]!);
function lines(text: string, width: number) {
  const result: string[] = []; let row = '', units = 0;
  for (const character of text) { const size = /[\x20-\x7e]/u.test(character) ? .55 : 1; if (units + size > width) { result.push(row); row = ''; units = 0; } row += character; units += size; }
  if (row) result.push(row); return result;
}
export function editableExplanationCard(item: { label: string; detail?: string; value?: string }, palette: Record<string, string>) {
  const color = (key: string, fallback: string) => /^#[a-f\d]{3,8}$/iu.test(palette[key] ?? '') ? palette[key] : fallback;
  const ink = color('ink', '#20233C'), accent = color('accent', '#575BC5'), background = color('background', '#EDF3FC');
  const label = lines(item.label, 13).slice(0, 2), detail = lines(item.detail ?? '', 17).slice(0, item.value ? 3 : 6);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="380" viewBox="0 0 520 380"><rect width="520" height="380" fill="${background}"/><rect x="30" y="30" width="9" height="48" rx="4" fill="${accent}"/><g font-family="PingFang SC,Noto Sans CJK SC,Microsoft YaHei,sans-serif" fill="${ink}">${label.map((text, i) => `<text x="56" y="${65 + i * 43}" font-size="35" font-weight="700">${xml(text)}</text>`).join('')}${item.value ? `<text x="40" y="192" font-size="75" fill="${accent}" font-weight="750">${xml(item.value)}</text>` : ''}${detail.map((text, i) => `<text x="40" y="${(item.value ? 239 : 145) + i * 30}" font-size="25">${xml(text)}</text>`).join('')}<text x="40" y="355" font-size="16" fill="${accent}">内容示意 · 基于已确认口播</text></g></svg>`;
}

export async function applyLayoutRepairs(current: EditorialShots, decisions: Decisions, captions: Caption[], plan: RemotionInput,
  manifest: { layouts: Array<{ id: string }>; palette: Record<string, string> }, directory: string, round: number,
  probe: (file: string) => Promise<{ width: number; height: number }>) {
  const edits = decisions.edits.slice().sort((a, b) => a.first - b.first);
  let previous = -1;
  const changes = new Map<number, { last: number; chapter: StyleChapter; materials: ShotMaterial[] }>();
  const added: ShotMaterial[] = [];
  const allSpoken = plan.narration.join('');
  for (const [index, edit] of edits.entries()) {
    const first = current.chapters[edit.first], last = current.chapters[edit.last];
    if (!first || !last || edit.last < edit.first || edit.first <= previous || !manifest.layouts.some(layout => layout.id === edit.layout)) throw Error('修订范围或版式不属于当前模板。');
    if (edit.layout === 'single' && edit.items.length !== 1 || edit.layout === 'split' && edit.items.length !== 2 || edit.layout === 'detail-strip' && edit.items.length > 3) throw Error('修订素材数量与模板槽位不符。');
    const materials: ShotMaterial[] = [];
    const items: StyleChapter['items'] = [];
    for (const [i, item] of edit.items.entries()) {
      const caption = captions[item.caption], at = caption && narrationAnchor(caption, item.phrase);
      if (at === undefined || at < first.start - .035 || at >= last.end) throw Error('版式修订未对齐实际口播。');
      const selected = item.asset ? current.materials.find(asset => asset.path === item.asset && asset.kind === 'official_image' && !asset.derivedFromSha256) : undefined;
      if (item.asset && !selected || item.target && !selected) throw Error('修订引用了未核验素材。');
      if (item.value && !allSpoken.includes(item.value)) throw Error('数据卡的值必须来自已确认口播。');
      let path = selected?.path;
      if (selected && item.target) {
        const original = await readFile(join(directory, selected.path));
        if (createHash('sha256').update(original).digest('hex') !== selected.sha256) throw Error('局部素材校验值不一致。');
        const size = await probe(join(directory, selected.path));
        if (!(size.width > 0 && size.height > 0)) throw Error('无法读取原始画面尺寸。');
        const target = item.target, view = [target.left * size.width, target.top * size.height, target.width * size.width, target.height * size.height];
        const type = selected.path.endsWith('.png') ? 'png' : selected.path.endsWith('.webp') ? 'webp' : 'jpeg';
        const bytes = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${view[2]}" height="${view[3]}" viewBox="${view.join(' ')}"><image width="${size.width}" height="${size.height}" href="data:image/${type};base64,${original.toString('base64')}"/></svg>`);
        path = `assets/focus-${round}-${index}-${i}.svg`; await writeFile(join(directory, path), bytes);
        const derived = { ...selected, path, title: item.label, sha256: createHash('sha256').update(bytes).digest('hex'), derivedFromSha256: selected.sha256, focus: target };
        materials.push(derived); added.push(derived);
      } else if (selected) materials.push(selected);
      else {
        path = `assets/explanation-${round}-${index}-${i}.svg`;
        await writeFile(join(directory, path), editableExplanationCard(item, manifest.palette));
      }
      items.push({ label: item.label, detail: item.detail, kind: 'image', path, at: i === 0 ? 0 : at - first.start });
    }
    const chapter: StyleChapter = { ...first, end: last.end, title: edit.title, summary: '', layout: edit.layout, items,
      cards: [], highlights: [], motions: [], story: undefined, motionDiagram: undefined, motionGraphic: undefined, motionRelay: undefined,
      source: plan.language === 'zh' ? (materials.length ? '来源 · 官网页面；信息卡为内容示意' : '内容示意 · 基于已确认口播与官方来源') : 'Official pages and labeled explanation',
      evidence: materials.length ? [...new Set(materials.flatMap(asset => asset.url ?? []))] : plan.sources };
    changes.set(edit.first, { last: edit.last, chapter, materials }); previous = edit.last;
  }
  const chapters: StyleChapter[] = [], storyboard: EditorialShots['storyboard'] = [];
  for (let i = 0; i < current.chapters.length; i++) {
    const change = changes.get(i);
    chapters.push(change?.chapter ?? current.chapters[i]);
    storyboard.push(change ? { shotId: change.chapter.id, start: change.chapter.start, end: change.chapter.end,
      spoken: captions.filter(cue => cue.startMs < change.chapter.end * 1000 && cue.endMs > change.chapter.start * 1000).map(cue => cue.text).join(''),
      status: change.materials.length ? 'matched_official_material' : 'template_graphic', materials: change.materials } : current.storyboard[i]);
    if (change) i = change.last;
  }
  return { ...current, chapters, storyboard, materials: [...current.materials, ...added], changes: edits.length };
}

export async function repairTemplateLayouts(task: AgentTask, plan: RemotionInput, current: EditorialShots, captions: Caption[],
  review: unknown, round: number, options: RuntimeExecutionOptions, run: Command) {
  if (!options.cwd) return;
  const publicDir = join(options.cwd, 'remotion/public');
  const manifest = JSON.parse(await readFile(join(options.cwd, 'remotion/template.json'), 'utf8')) as { layouts: Array<{ id: string }>; palette: Record<string, string> };
  const directory = join(options.cwd, 'layout-repair', String(round)); await mkdir(directory, { recursive: true });
  const compile = (decisions: Decisions) => applyLayoutRepairs(current, decisions, captions, plan, manifest, publicDir, round, async file => {
    const result = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', file], 10000) as { stdout: string };
    return JSON.parse(result.stdout).streams[0];
  });
  // Freshly acquired evidence changes the available solution; never resurrect
  // the previous pool's cached edits in place of letting the Agent use it.
  if (!current.materials.some(asset => asset.path.startsWith('assets/refill-')) && task.retryOfTaskId && /^[a-z\d_-]{1,100}$/iu.test(task.retryOfTaskId)) {
    try {
      const previous = join(options.cwd, '..', '..', task.retryOfTaskId);
      const journal = JSON.parse(await readFile(join(previous, 'recovery.json'), 'utf8'));
      if (journal.task.workspaceId === task.workspaceId && journal.runtimeId === task.input.targetRuntimeId &&
        journal.task.input.remotionDraftTaskId === task.input.remotionDraftTaskId &&
        journal.task.input.remotionVisualFeedback === task.input.remotionVisualFeedback &&
        JSON.stringify(remotionInputSchema.parse(journal.task.input.remotionProduction)) === JSON.stringify(plan)) {
        const decisions = layoutRepairs.parse(JSON.parse(await readFile(join(previous, 'workdir/layout-repair', String(round), 'decisions.json'), 'utf8')));
        const result = await compile(decisions);
        await writeFile(join(directory, 'decisions.json'), JSON.stringify(decisions, null, 2));
        await options.onEvent?.({ level: 'info', message: '已复用上次通过校验的镜头修订决定。',
          metadata: { progress: true, category: 'plan', kind: 'remotion_plan_recovery', itemId: 'remotion_plan_recovery', status: 'completed', label: '已复用上次通过校验的镜头修订决定。' } });
        return result;
      }
    } catch { options.signal?.throwIfAborted(); /* Invalid or absent cached decisions go through the Agent again. */ }
  }
  const assets = current.materials.filter(asset => asset.kind === 'official_image' && !asset.derivedFromSha256);
  const references = assets.map(asset => join(publicDir, asset.path));
  const checked = join(options.cwd, 'editorial-review/0');
  references.push(...(await readdir(checked).catch(() => [])).filter(name => /^review-\d+\.jpg$/u.test(name)).sort().slice(0, 5).map(name => join(checked, name)));
  const prompt = 'Correct the review using only the locked template layouts and approved narration. Do not change the script, audio or style. The first attached images correspond to assets in order; remaining images are rendered contact sheets, one cell every two seconds. Choose exact existing scene ranges, actual subtitle anchors, and semantically appropriate materials. A full page is not evidence of an unseen control: use a real visible target crop, or an explicitly labeled explanation card grounded in the narration. Do not fabricate a product screen. For suggested workflows or audience categories, use concise explanatory cards. Use available layouts and their slot counts; never choose a layout absent from the manifest. first/last ranges are inclusive and disjoint. Subdivide a long hold if different narrative beats need different visual content. Any item without asset becomes an editable labeled explanation card, with template colors. Numeric value must occur literally in the approved narration. Exact image target coordinates are normalized to the original image, not the contact sheet. Later items appear at their actual caption phrase; first item is visible from the scene start. Return JSON only {"edits":[{"first":0,"last":0,"title":"short title","reason":"specific correction","layout":"one actual layout id","items":[{"caption":0,"phrase":"exact subtitle substring","label":"short label","detail":"concise explanation","value":"optional literal value","asset":"optional exact verified asset path","target":{"left":0.1,"top":0.1,"width":0.5,"height":0.5}}]}]}. Omit asset and target for explanation cards. Omit value when not needed.\n'
    + JSON.stringify({ review, layouts: manifest.layouts, narration: plan.narration, sources: plan.sources,
      assets: assets.map(({ path, title, description }) => ({ path, title, description })), scenes: current.chapters.map((scene, i) => ({ i, start: scene.start, end: scene.end, layout: scene.layout, title: scene.title, spoken: current.storyboard[i]?.spoken })),
      captions: captions.map((cue, i) => ({ i, start: cue.startMs / 1000, end: cue.endMs / 1000, text: cue.text })) });
  let failure = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const output = await executeLocalCliAgentTask({ ...task, kind: 'local_cli_agent', input: { agentName: '模板分镜修订', outputContract: 'project_json',
      instructions: 'Return executable layout decisions using the provided template, evidence and exact narration anchors. Never modify files or run tools.',
      preferredProviderId: task.input.preferredProviderId, cliModels: task.input.cliModels, prompt: prompt + (failure ? '\nPrevious validation failure: ' + failure : '') } }, { ...options, readOnlyAgent: true, visualReferences: references });
    try {
      const decisions = layoutRepairs.parse(JSON.parse(String(output.result.displayText).trim().replace(/^```(?:json)?\s*|\s*```$/gu, '')));
      const result = await compile(decisions);
      await writeFile(join(directory, 'decisions.json'), JSON.stringify(decisions, null, 2)); return result;
    } catch (error) { failure = error instanceof Error ? error.message.slice(0, 1200) : 'Invalid layout decisions.'; }
  }
}
