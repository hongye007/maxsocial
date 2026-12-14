import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RemotionInput, RemotionShotFocus } from '@maxsocial/shared';
import { createRemotionMaterialSearch, type OfficialImage } from './video-materials.js';
import type { Caption, StyleChapter } from './video-timeline.js';
import type { RuntimeExecutionOptions } from './mock-executor.js';

export type ShotMaterial = Omit<OfficialImage, 'url'> & {
  url?: string;
  kind: 'official_image' | 'official_demo' | 'generated_illustration' | 'user_image';
  provider?: 'atomflow';
  model?: string;
  sourceStart?: number;
  sourceEnd?: number;
  derivedFromSha256?: string;
  sourcePlaybackRate?: number;
  focus?: RemotionShotFocus;
};

export type RemotionStoryboardShot = { shotId: string; start: number; end: number; spoken: string; status: string; materials: ShotMaterial[];
  motionAssets?: import('@maxsocial/shared').MotionBeat[];
  motionGraphic?: import('@maxsocial/shared').MotionGraphic;
  motionRelay?: import('@maxsocial/shared').MotionRelayBoard;
  motion?: { effect: 'focus' | 'state-change' | 'process'; reason: string; applied: 'guided-overlay' | 'continuous-evidence' | 'diagram';
    cues: Array<{ audioAt: number; sourceAt: number; label: string; target?: RemotionShotFocus }> } };

export async function fillRemotionShots(plan: RemotionInput, chapters: readonly StyleChapter[], captions: readonly Caption[],
  destination: string, options: RuntimeExecutionOptions, probeDemo: (path: string) => Promise<number>, websiteImages: readonly OfficialImage[] = []) {
  const catalog = await createRemotionMaterialSearch(plan.sources, destination, options.signal, websiteImages);
  const zh = plan.language === 'zh';
  const shots: StyleChapter[] = [];
  const storyboard: RemotionStoryboardShot[] = [];
  const materials = new Map<string, ShotMaterial>(websiteImages.map(image => [image.path, { ...image, kind: 'official_image' }]));
  let previous: string[] = [];
  let requestedDemo = false;
  let requestedIllustration = false;
  let warnings = 0;

  for (const [index, chapter] of chapters.entries()) {
    options.signal?.throwIfAborted();
    const cues = captions.filter(cue => cue.startMs < chapter.end * 1000 && cue.endMs > chapter.start * 1000);
    const spoken = cues.map(cue => cue.text).join(zh ? '' : ' ');
    const section = cues[0]?.section ?? 0;
    const hint = plan.visual[section] ?? '';
    let status = 'template_graphic';
    const chosen: ShotMaterial[] = [];
    let next = chapter;
    const comicPanel = chapter.layout === 'comic-panel';
    const hasMediaSlot = comicPanel || !['feature-grid', 'leaderboard', 'matrix', 'cards'].includes(chapter.layout);
    const concept = !requestedIllustration && hasMediaSlot &&
      (/概念插画|原创插画|concept art|editorial illustration/iu.test(hint) ||
        (index === 0 && /插画|示意|错位|闪现|metaphor|illustrat|concept/iu.test(hint))) &&
      !/真实界面|实际操作|实机|official screenshot|live demo/iu.test(spoken);

    if (hasMediaSlot) {
      if (concept && options.remotionIllustration) {
        requestedIllustration = true;
        await options.onEvent?.({ level: 'info', message: '正在为开场的抽象概念生成 1 张 Atomflow 插画。' });
        try {
          const bytes = Buffer.from(await options.remotionIllustration(section));
          if (bytes.length > 16 * 1024 * 1024 || !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
            throw Error('Atomflow 返回的插画无法读取。');
          }
          const name = 'concept-illustration.png';
          await writeFile(join(destination, name), bytes);
          chosen.push({ kind: 'generated_illustration', path: 'assets/' + name, title: zh ? '概念插画' : 'Concept illustration',
            description: spoken, sha256: createHash('sha256').update(bytes).digest('hex'), provider: 'atomflow', model: 'gpt-image-2' });
        } catch (error) {
          options.signal?.throwIfAborted();
          warnings++;
          await options.onEvent?.({ level: 'warning', message: error instanceof Error ? error.message : 'Atomflow 插画生成失败。' });
          status = 'illustration_unavailable';
        }
      } else if (!concept) {
        const overview = /真实产品界面|产品概览|实际操作中|product overview|real product interface/iu.test(spoken) &&
          /演示视频|录屏|product demo|screencast/iu.test(hint);
        if (overview && !requestedDemo) {
          requestedDemo = true;
          await options.onEvent?.({ level: 'info', message: '正在从官方来源查找可用于产品概览镜头的演示视频。' });
          const demo = await catalog.overviewDemo();
          if (demo) {
            const duration = await probeDemo(demo.path).catch(() => 0);
            options.signal?.throwIfAborted();
            if (duration >= chapter.end - chapter.start + .2) {
              chosen.push({ ...demo, kind: 'official_demo', sourceStart: 0, sourceEnd: chapter.end - chapter.start });
            }
          }
        }
        if (!chosen.length) {
          // Match what's being said first. The editorial note supplies context only for a genuine overview.
          const direct = await catalog.search(spoken, previous, false);
          const reference = !direct && (overview || /界面|截图|录屏|运行页|screenshot|interface/iu.test(hint))
            ? await catalog.search(hint, previous, overview) : undefined;
          const hit = direct || reference;
          if (hit) {
            chosen.push({ ...hit.image, kind: 'official_image' });
            status = direct && !overview ? 'matched_official_material' : 'official_overview';
          } else {
            warnings++;
            status = 'no_matching_official_material';
          }
        }
        if (chapter.layout === 'split' && chosen[0]?.kind === 'official_image') {
          const other = await catalog.search(spoken, [chosen[0].url!], false);
          if (other?.matched && other.image.url !== chosen[0].url) chosen.push({ ...other.image, kind: 'official_image' });
        }
      }
      if (chosen.length) {
        const lead = chosen[0];
        if (lead.kind === 'generated_illustration' || lead.kind === 'official_demo') status = lead.kind;
        const items = chosen.map(material => ({ label: material.title, kind: material.kind === 'official_demo' ? 'video' : 'image',
          path: material.path, ...(material.kind === 'official_demo' ? { mediaStart: material.sourceStart, mediaEnd: material.sourceEnd } : {}) }));
        next = { ...chapter,
          title: index === 0 ? chapter.title : lead.title,
          layout: chapter.layout === 'split' && chosen.length < 2 ? 'single' : chapter.layout,
          source: lead.kind === 'generated_illustration' ? (zh ? '概念插画 · AI 生成' : 'AI-generated concept illustration') :
            lead.kind === 'official_demo' ? (zh ? '来源 · 官方产品演示' : 'Source · Official product demo') :
            status === 'official_overview' ? (zh ? '来源 · 官方界面参考' : 'Source · Official interface reference') :
              (zh ? '来源 · 官方文档' : 'Source · Official documentation'),
          items: comicPanel ? [...items, ...chapter.items.slice(-2)] : items,
          evidence: chosen.flatMap(material => material.url ?? []) };
      } else if (status !== 'template_graphic') {
        const illustrationItems = chapter.items.filter(item => !item.path);
        next = { ...chapter, layout: chapter.layout === 'split' ? 'single' : chapter.layout,
          source: zh ? '流程示意 · 按口播编排' : 'Diagram · Based on narration',
          items: illustrationItems.length ? illustrationItems :
            [{ label: zh ? '流程示意' : 'Workflow illustration', detail: cues[0]?.text }], evidence: [] };
      }
    } else {
      next = { ...chapter, items: chapter.items.filter(item => !item.path) };
    }
    for (const material of chosen) materials.set(material.path, material);
    previous = chosen.flatMap(material => material.url ?? []);
    storyboard.push({ shotId: chapter.id, start: chapter.start, end: chapter.end, spoken, status, materials: chosen });
    shots.push(next);
  }
  if (!storyboard.some(shot => shot.materials.some(material => material.url))) {
    throw Error('分镜缺少可核验的官方画面，已停在素材准备。');
  }
  return { chapters: shots, storyboard, materials: [...materials.values()], warnings, findOfficialDemo: catalog.overviewDemo };
}
