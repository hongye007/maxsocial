import { maxVisualHold, motionCutScript, readFreezeIntervals, summarizeVisualTimeline, visualDetailCuts, type MotionEvent, type VisualSlot } from './mixed-source-motion.js';
import { downloadOfficial, readPreviousMixedSourceVoice, readVerifiedBaselineMedia, stageMixedSourceSupplements } from './mixed-source-supplement.js';
import { buildEditorialShots, editorialVisualStyle, hasEditorialCuePlan, readOfficialOperation, stageEditorialVisuals } from './mixed-source-editorial.js';
import { briefingStyle, engineeringGridStyle, engineeringGridChrome, showcaseStyle, speakerIcon } from './showcase-style.js';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidenceShowcaseSections, interactiveShowcase, githubV2TemplateSource, mixedSourceNarration, mixedSourceNarrationCues, mixedSourceMaterialPolicy, mixedSourceRecipe, mixedSourceTemplates, type MixedSourceMaterialRevision, showcaseClosing, showcaseNarration, showcaseOpening } from '@maxsocial/shared';
import { checkCapture, checkEvidence, checkOfficialImage, evidenceLabels, recordEvidence, type Capture, type Evidence, type EvidenceSlot } from './mixed-source-evidence.js';
import { runControlledProcess } from './controlled-process.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';

type Cue = { text: string; start: number; end: number };
export type MixedSourceVoice = {
  audio: string;
  timing: Array<{ start: number; end: number }> | null;
  provenance: { provider: string; providerRequestId: string | null };
};
const mediaDir = fileURLToPath(new URL('./mixed-media/', import.meta.url));
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const font = '/System/Library/Fonts/Supplemental/Arial Unicode.ttf';
const githubV2TemplatePath = fileURLToPath(new URL('./github-v2-bundle/assets/video-template-v2/index.html', import.meta.url));
const entry = join(mediaDir, 'node_modules/hyperframes/bin/hyperframes.mjs');
export function mixedSourceAvailable() {
  return process.platform === 'darwin' && [entry, chrome, font, join(mediaDir, 'capture.mjs')].every(existsSync);
}

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);

function stamp(time: number) {
  const ms = Math.round(time * 1000);
  return [Math.floor(ms / 3_600_000), Math.floor(ms / 60_000) % 60, Math.floor(ms / 1000) % 60]
    .map(part => String(part).padStart(2, '0')).join(':') + ',' + String(ms % 1000).padStart(3, '0');
}

const srt = (cues: Cue[]) => cues.map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`).join('\n');

type MixedSelection = { templateId?: string; templateVersion?: string; materialPolicy?: string; skillRevision?: string; scriptSections?: string[]; scriptDigest?: string };

export async function executeMixedSourceVideo(options: RuntimeExecutionOptions, selection: MixedSelection, materialRevision?: MixedSourceMaterialRevision): Promise<RuntimeExecutionResult> {
  const directory = options.cwd;
  if (!directory || !options.mixedVoice || !mixedSourceAvailable()) throw new Error('Mixed-source media tools are not installed.');
  const governed = Boolean(selection.materialPolicy);
  const template = mixedSourceTemplates.find(candidate => candidate.id === selection.templateId && candidate.version === selection.templateVersion);
  if (governed && (!template || selection.materialPolicy !== mixedSourceMaterialPolicy.id
    || selection.skillRevision !== mixedSourceMaterialPolicy.skillRevision)) throw new Error('Unsupported Skill material policy or template version.');
  const briefing = template?.style === 'ice-blue-grid';
  const usesEngineeringGrid = template?.style === 'engineering-grid';
  let gridCss = '';
  if (usesEngineeringGrid) {
    const original = await readFile(githubV2TemplatePath, 'utf8');
    if (createHash('sha256').update(original).digest('hex') !== githubV2TemplateSource.sha256) {
      throw new Error('Bundled GitHub V2 template failed its revision check.');
    }
    gridCss = original.match(/<style>([\s\S]*?)<\/style>/)?.[1].replace(/@font-face\s*\{[^}]*\}/g, '') ?? '';
    if (!gridCss) throw new Error('Bundled GitHub V2 template styles are missing.');
  }

  const run = (command: string, args: string[], timeout = 120_000) =>
    runControlledProcess(command, args, { cwd: directory, signal: options.signal, timeout, maxBuffer: 8 * 1024 * 1024 });
  const ffmpeg = (args: string[]) => run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args]);
  const probe = async (file: string) => JSON.parse((await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], 15_000)).stdout) as {
    format: { duration: string }; streams: Array<{ codec_type: string; width?: number; height?: number }>;
  };
  const notify = (message: string, executor: string, level: 'info' | 'warning' = 'info') => options.onEvent?.({ level, message, metadata: { executor } });
  const narrationSections = governed ? selection.scriptSections ?? evidenceShowcaseSections
    : [showcaseOpening, ...interactiveShowcase.map(source => source.narration), showcaseClosing];
  const sections = mixedSourceNarrationCues(narrationSections);
  const narration = governed ? mixedSourceNarration(narrationSections) : showcaseNarration;
  if (sections.length !== 7 || sections.some(section => !section.length)
    || (selection.scriptSections && createHash('sha256').update(JSON.stringify(narration)).digest('hex') !== selection.scriptDigest)) {
    throw new Error('Narration does not match the approved draft.');
  }
  if (materialRevision) {
    await notify(`已盘点五个项目的镜头缺口；已查 ${materialRevision.libraryChecked} 项库素材，匹配来源 ${materialRevision.libraryMatches} 项。`, 'desktop_runtime');
  }
  const fetched: Evidence[] = [];
  let capture: Capture | undefined;
  if (governed) await notify('按素材规则核验官方来源、证据类别和使用边界。', 'desktop_runtime');
  for (const [i, source] of interactiveShowcase.entries()) {
    await notify(`正在取材 · ${source.name}`, 'desktop_runtime');
    if (!('media' in source)) {
      const recordDemo = async () => run(process.execPath, [join(mediaDir, 'capture.mjs'), directory], 45_000);
      try { await recordDemo(); } catch {
        options.signal?.throwIfAborted();
        await notify('网页首轮录制未完成，正在重新打开官方演示。', 'desktop_runtime', 'warning');
        await recordDemo();
      }
      capture = JSON.parse(await readFile(join(directory, 'capture.json'), 'utf8')) as Capture;
      const captured = await probe('capture.webm');
      const trim = Math.max(0, Number(captured.format.duration) - Number(capture.elapsed));
      await ffmpeg(['-ss', String(trim), '-i', 'capture.webm', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', 'demo.mp4']);
      const duration = Number((await probe('demo.mp4')).format.duration);
      if (governed) checkCapture(capture, duration);
      fetched.push(await recordEvidence(directory, { file: 'demo.mp4', original: 'capture.webm', duration,
        sourceDuration: Number(captured.format.duration), normalizedStart: trim, kind: 'interactive_capture', origin: capture.url,
        edits: '移除页面加载段，转码并去除源音轨' }));
      continue;
    }
    const still = source.media.endsWith('.png');
    const original = `source-${i}.${still ? 'png' : 'gif'}`;
    const cached = materialRevision && await readVerifiedBaselineMedia(directory, materialRevision.baselineTaskId, original, materialRevision.baselineHashes[i]);
    const bytes = cached || await downloadOfficial(source.media, options.signal);
    if (cached) await notify(`已复用同项目、哈希一致的官方素材 · ${source.name}`, 'desktop_runtime');
    if (governed) checkOfficialImage(bytes, still);
    await writeFile(join(directory, original), bytes);
    if (still) {
      await ffmpeg(['-xerror', '-i', original, '-frames:v', '1', '-update', '1', `scene-${i}.png`]);
      fetched.push(await recordEvidence(directory, { file: `scene-${i}.png`, original, duration: 0, sourceDuration: 0,
        kind: 'official_still', origin: source.media, edits: '静帧转为 PNG' }));
      continue;
    }
    const file = `scene-${i}.mp4`;
    const convert = (strict: boolean) => ffmpeg([...(strict ? ['-xerror'] : []), '-i', original, '-an', '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    let recovered = false;
    try { await convert(true); } catch {
      options.signal?.throwIfAborted();
      await notify(`${source.name} 官方动画含损坏帧，正在保留可解码画面。`, 'desktop_runtime', 'warning');
      recovered = true;
      await convert(false);
      await ffmpeg(['-xerror', '-i', file, '-f', 'null', '-']);
    }
    fetched.push(await recordEvidence(directory, { file, original, duration: Number((await probe(file)).format.duration),
      sourceDuration: Number((await probe(original)).format.duration), kind: 'official_animation', origin: source.media,
      edits: recovered ? '保留可解码帧并转码为 30 fps' : '转码为 30 fps' }));
  }
  if (!capture) throw new Error('The official interactive capture is missing.');
  if (governed) {
    await checkEvidence(directory, fetched, capture);
    await notify('五份素材均通过官方来源与证据类别检查，使用范围记为内部待审。', 'desktop_runtime');
  }
  const supplements = materialRevision ? await stageMixedSourceSupplements(directory, materialRevision, options.signal, options.mixedMaterial) : [];
  for (const supplement of supplements) {
    await ffmpeg(['-xerror','-i',supplement.file,'-f','null','-']);
    const action = supplement.retrieval === 'workspace_library' ? '复用素材库' : supplement.retrieval === 'verified_project_source' ? '复用已校验镜头' : '补采通过';
    await notify(`${action} · ${interactiveShowcase[supplement.sourceIndex].name} · ${supplement.label}`, 'desktop_runtime');
  }
  const cachedVoice = materialRevision && await readPreviousMixedSourceVoice(directory, materialRevision.baselineTaskId, narration);
  if (cachedVoice) await notify('已复用上版已确认配音和字符时间戳。', 'desktop_runtime');
  else await notify('正在生成连续配音和字符时间戳。', 'elevenlabs_via_maxsocial_api');
  const voice = cachedVoice || await options.mixedVoice();
  await writeFile(join(directory, 'narration.mp3'), Buffer.from(voice.audio, 'base64'), { mode: 0o600 });
  const duration = Math.ceil(Number((await probe('narration.mp3')).format.duration) * 30) / 30;
  if (!Number.isFinite(duration) || duration < 25 || duration > 90) throw new Error('Narration failed the 25–90 second duration gate.');
  const lines = sections.flat();
  let offset = 0;
  let cues = lines.map(text => {
    const count = Array.from(text).length;
    const start = voice.timing?.[offset]?.start ?? -1;
    const end = voice.timing?.[offset + count - 1]?.end ?? -1;
    offset += count + 1;
    return { text, start, end };
  });
  let alignment = 'elevenlabs-character-timing';
  if (!voice.timing || cues.some((cue, i) => cue.start < 0 || cue.end <= cue.start || cue.end > duration + .1 || (i ? cue.start < cues[i - 1].start + .15 : cue.start > 1))) {
    await notify('供应商时间戳不可用，正在复用配音并切换到本地语音对齐。', 'desktop_runtime', 'warning');
    await writeFile(join(directory, 'source.srt'), srt(lines.map((text, i) => ({ text, start: i * 3, end: (i + 1) * 3 }))));
    await run(process.env.MAXSOCIAL_ALIGNMENT_PYTHON ?? 'python3', [fileURLToPath(new URL('./narration-alignment.py', import.meta.url)), directory], 600_000);
    const result = JSON.parse(await readFile(join(directory, 'alignment.json'), 'utf8'));
    cues = result.cues;
    alignment = result.report.method;
  }
  await notify('按口播时间轴编排演示镜头、局部切换和动效。', 'hyperframes');
  await copyFile(join(mediaDir, 'node_modules/gsap/dist/gsap.min.js'), join(directory, 'gsap.min.js'));
  await copyFile(font, join(directory, 'caption.ttf'));
  const labels = ['机器拆解', '产线瓶颈', '生物机制', '流程分支', '软件调用'];
  const timed = (id: string, start: number, end: number, track: number, classes = '') =>
    `id="${id}" class="clip ${classes}" data-start="${start}" data-duration="${end - start}" data-track-index="${track}"`;
  const snap = (seconds: number) => Math.round(seconds * 30) / 30;
  const markup: string[] = [];
  const tweens: string[] = [];
  const slots: EvidenceSlot[] = [];
  const visualSlots: VisualSlot[] = [];
  const effects: MotionEvent[] = [];
  const plannedCuts: MotionEvent[] = [];
  async function scanFreezes(file: string, seconds: number, crop = '') {
    const scan = await run('ffmpeg', ['-hide_banner','-i',file,'-t',String(seconds),'-vf',
      crop + 'freezedetect=n=-48dB:d=2','-an','-f','null','-']);
    return readFreezeIntervals(scan.stderr, seconds);
  }
  async function registerVisual(slot: VisualSlot, file?: string) {
    if (!governed) return;
    visualSlots.push(slot);
    const seconds = slot.end - slot.start;
    const frozen = file ? (await scanFreezes(file, seconds)).map(range => ({ start: slot.start + range.start, end: slot.start + range.end })) : [slot];
    plannedCuts.push(...visualDetailCuts(slot, frozen));
  }
  const supplementalBindings: Array<Record<string, unknown>> = [];
  const useEditorial = governed && Boolean(materialRevision) && hasEditorialCuePlan(cues);
  let editorial: { shots: ReturnType<typeof buildEditorialShots>; recordings: Awaited<ReturnType<typeof readOfficialOperation>>[] } | undefined;
  if (useEditorial) {
    if (alignment !== 'elevenlabs-character-timing' || !voice.timing) throw new Error('逐句镜头编排需要已确认口播的实测字符时间。');
    await notify('补录官方样例中的产线参数变化与 Anima 条件切换。', 'desktop_runtime');
    const recordings = await Promise.all((['factory', 'anima'] as const).map(async subject => {
      const command = [join(mediaDir, 'capture-editorial.mjs'), directory, subject];
      try { await run(process.execPath, command, 55_000); } catch {
        options.signal?.throwIfAborted();
        await notify(`官方样例录制未完成，正在重试 · ${subject}`, 'desktop_runtime', 'warning');
        await run(process.execPath, command, 55_000);
      }
      const clip = await probe(subject + '-operation.webm');
      return readOfficialOperation(directory, subject, Number(clip.format.duration));
    }));
    const extra = async (sourceIndex: number) => {
      const asset = supplements.find(source => source.sourceIndex === sourceIndex);
      if (!asset) throw new Error('Missing approved supplemental source: ' + sourceIndex);
      if (asset.kind !== 'official_animation') return { file: asset.file, url: asset.url, type: asset.label };
      const file = `editorial-extra-${sourceIndex}.mp4`;
      await ffmpeg(['-i', asset.file, '-an', '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
      return { file, url: asset.url, type: asset.label, from: .1, to: Math.min(5, Number((await probe(file)).format.duration) - .05) };
    };
    const [beeAlternative, factoryOverview, animaDetail, seeCodeSteps] = await Promise.all([0, 1, 2, 4].map(extra));
    const shots = buildEditorialShots(cues, voice.timing, duration, fetched, capture, recordings[0], recordings[1],
      { beeAlternative, factoryOverview, animaDetail, seeCodeSteps });
    editorial = { shots, recordings };
    for (const asset of supplements) {
      const bound = shots.find(shot => shot.source?.url === asset.url && (asset.sourceIndex !== 3 || shot.mode === 'result'));
      if (!bound) throw new Error('Approved supplement is not used: ' + asset.label);
      supplementalBindings.push({ ...asset, file: undefined, boundCue: bound.cue, start: bound.start, end: bound.end,
        narration: cues[bound.cue - 1].text });
    }
    const staged = await stageEditorialVisuals(shots, ffmpeg, timed, probe);
    markup.push(...staged.markup);
    visualSlots.push(...staged.slots);
    effects.push(...staged.effects);
    await notify(`已将 ${cues.length} 条口播映射到 ${shots.length} 段镜头，操作与结果分别绑定。`, 'desktop_runtime');
  }
  let cursor = 0;
  for (const [i, section] of sections.entries()) {
    const firstCueIndex = cursor;
    const start = i === 0 ? 0 : snap(cues[cursor].start);
    cursor += section.length;
    const end = cues[cursor] ? snap(cues[cursor].start) : duration;
    const length = end - start;
    const source = i === 0 ? fetched[0] : fetched[i - 1];
    const index = Math.max(0, i - 1);
    const title = i === 0 ? '五个开源与交互项目' : interactiveShowcase[index]?.name ?? '把复杂系统讲明白';
    const caption = i === 0 ? '五个项目，从机器内部讲到软件调用' : labels[index] ?? '用动作和结果解释变化';
    markup.push(`<div ${timed('heading-' + i, start, end, 0)}><h1 class="title">${escapeHtml(title)}</h1><div class="deck">${caption}</div>${usesEngineeringGrid ? '<i class="grid-title-mark detail-title-mark"></i>' : briefing ? '<i class="chapter-rule"></i>' : ''}<div class="progress">${labels.map((_, j) => `<i class="${j === index && source ? 'current' : ''}"></i>`).join('')}</div></div>`);
    effects.push({ target: 'heading-' + i, start, end: Math.min(end, start + .42), kind: 'title' });
    if (usesEngineeringGrid) tweens.push(`tl.from('#heading-${i} .detail-title-mark',{scaleX:0,duration:.42,ease:'power3.out'},${start});`);
    else if (briefing) tweens.push(`tl.from('#heading-${i} .chapter-rule',{scaleX:0,duration:.42,ease:'power3.out'},${start});`);
    else tweens.push(`tl.from('#heading-${i} .title',{y:12,opacity:.65,duration:.23,ease:'power2.out'},${start});`);
    if (!source && editorial) continue;
    if (!source) {
      markup.push(`<div ${timed('closing', start, end, 1)}>选一个动作<br><span id="closing-line">把结果给观众看</span></div>`);
      const reveal = snap(start + length / 2);
      effects.push({ target: 'closing-line', start: reveal, end: reveal + .24, kind: 'closing_reveal' });
      tweens.push(`tl.set('#closing-line',{opacity:0},${start});tl.to('#closing-line',{opacity:1,duration:.24},${reveal});`);
      if (governed) visualSlots.push({ id: 'closing', kind: 'closing', start, end });
      continue;
    }
    const still = source.duration === 0;
    const type = evidenceLabels[source.kind];
    const sourceOut = Math.min(source.duration, length);
    slots.push({ sourceIndex: index, start, end, sourceIn: 0, sourceOut, heldSeconds: length - sourceOut,
      narration: section, label: type });
    if (editorial) continue;
    const shot = `hold-${i}.png`;
    const snapshotTime = i === 0 ? Math.min(1, source.duration / 2) : Math.max(0, source.duration - .25);
    if (still) await copyFile(join(directory, source.file), join(directory, shot));
    else await ffmpeg(['-ss', String(snapshotTime), '-i', source.file, '-frames:v', '1', '-update', '1', shot]);
    let media = `<img ${timed('fallback-' + i, start, end, 11)} src="${shot}" alt="">`;
    let primaryVideo: string | undefined;
    if (!still) {
      const file = `continuous-${i}.mp4`;
      primaryVideo = file;
      await ffmpeg(['-i', source.file, '-an', '-vf', `fps=30,tpad=stop_mode=clone:stop_duration=${length + 1}`, '-t', String(length + .1), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
      // Keep the still layer present throughout this chapter, including Chromium startup and clip boundaries.
      media += `<video ${timed('media-' + i, start, end, 2)} src="${file}" muted></video>`;
    }
    const demo = source.kind === 'interactive_capture';
    const supplement = i > 0 ? supplements.find(asset => asset.sourceIndex === index) : undefined;
    const minCut = demo ? Math.min(capture.clickOffset + 1, source.duration) : 2;
    const protectedCue = supplement && [
      /机械蜜蜂|打开外壳/, /设备数量|加工时间|对比产量/, /画面里|这张图|受体示意图/,
      /点击|点一下|下一步|标签已发送/, null
    ][index];
    const protectedIndex = protectedCue ? section.reduce((last, text, index) => protectedCue.test(text) ? index : last, -1) : -1;
    const extraCue = supplement ? Math.max(supplement.cue, protectedIndex + 1) : -1;
    const extraCueStart = extraCue >= 0 && extraCue < section.length ? cues[firstCueIndex + extraCue].start : end;
    const cut = supplement ? snap(Math.max(start + minCut, protectedIndex >= 0 ? extraCueStart : Math.min(extraCueStart, end - 2))) : end;
    if (supplement && (cut >= end - .5 || (demo && cut < start + capture.clickOffset + .5))) {
      throw new Error('No readable duration for the approved material binding: ' + title);
    }
    const focusId = 'focus-' + i;
    await registerVisual({ id: focusId, start, end: cut, kind: still ? 'still' : 'animation' }, primaryVideo);
    markup.push(`<div class="viewport playback${usesEngineeringGrid ? ' detail-stage' : ''}">
<div ${timed('viewport-' + i, start, end, 1, 'viewport stage-underlay' + (usesEngineeringGrid ? ' detail-stage' : ''))}>${usesEngineeringGrid ? engineeringGridChrome : ''}</div>
<div id="zoom-${i}" style="position:absolute;inset:${usesEngineeringGrid ? '30px 0 0' : '0'}" data-layout-allow-overflow><div id="${focusId}" class="evidence-focus">${media}</div>${demo ? '<div id="target"></div>' : ''}</div></div>
<div ${timed('source-' + i, start, end, 3, 'source')}>${type}</div>`);
    if (supplement) {
      const asset = 'supplement-shot-' + index;
      const animated = supplement.kind === 'official_animation';
      const second = animated ? asset + '.mp4' : supplement.file;
      if (animated) await ffmpeg(['-i', supplement.file, '-an', '-vf',
        `fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,tpad=stop_mode=clone:stop_duration=${end-cut}`,
        '-t', String(end-cut + .1), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', second]);
      const supplementalStill = animated ? asset + '.png' : second;
      if (animated) await ffmpeg(['-i', second, '-frames:v', '1', '-update', '1', supplementalStill]);
      const extraFocus = 'extra-focus-' + index;
      await registerVisual({ id: extraFocus, start: cut, end, kind: animated ? 'animation' : 'still' }, animated ? second : undefined);
      markup.push(`<div class="viewport playback supplement-view">
        <div ${timed(asset, cut, end, 8, 'viewport stage-underlay')}>${usesEngineeringGrid ? engineeringGridChrome : ''}</div>
        <div id="${extraFocus}" class="evidence-focus">
        <img ${timed(asset + '-still',cut,end,12)} src="${supplementalStill}" alt="">
        ${animated ? `<video ${timed(asset + '-video',cut,end,9)} src="${second}" muted></video>` : ''}</div></div>
        <div ${timed(asset + '-source',cut,end,10,'source supplement-source')}>${escapeHtml(supplement.label)}</div>`);
      supplementalBindings.push({ ...supplement, file: undefined, boundCue: extraCue, start: cut, end, narration: section[extraCue] });
    }
    if (demo) {
      const moment = Math.min(end - .45, start + Number(capture.clickOffset));
      effects.push({ target: 'target', start: moment, end: moment + .45, kind: 'interaction' });
      if (briefing || usesEngineeringGrid) tweens.push(`tl.to('#target',{opacity:1,duration:.16},${Math.max(start,moment-.15)});tl.to('#target',{opacity:0,duration:.25},${moment+.45});`);
      else tweens.push(`tl.to('#zoom-${i}',{scale:1.16,duration:.3},${Math.max(start,moment-.35)});tl.set('#target',{opacity:1},${Math.max(start,moment-.35)});tl.set('#target',{opacity:0},${moment+.3});`);
    }
  }
  const scale = 630 / capture.viewport.width;
  const target = capture.target as { x: number; y: number; width: number; height: number };
  const demoIndex = interactiveShowcase.findIndex(source => !('media' in source)) + 1;
  let glyphOffset = 0;
  const karaoke = cues.map((cue, index) => {
    const glyphs = Array.from(cue.text);
    const reading = alignment === 'elevenlabs-character-timing' ? voice.timing?.slice(glyphOffset, glyphOffset + glyphs.length) : undefined;
    glyphOffset += glyphs.length + 1;
    return { ...cue, glyphs: reading ? glyphs.map((text, j) => ({ text, end: reading[j].end })) : [], index };
  });
  for (const cue of karaoke) {
    const end = karaoke[cue.index + 1]?.start ?? duration;
    const text = cue.glyphs.length ? cue.glyphs.map((glyph, i) => {
      const id = `glyph-${cue.index}-${i}`;
      tweens.push(`tl.set('#${id}',{color:'${usesEngineeringGrid ? '#126c73' : briefing ? '#17645a' : '#92f9bb'}'},${glyph.end});`);
      return `<span id="${id}">${escapeHtml(glyph.text)}</span>`;
    }).join('') : escapeHtml(cue.text);
    markup.push(`<div ${timed('cue-' + cue.index, cue.index === 0 ? 0 : cue.start, end, 4, 'caption')}>${speakerIcon}<div class="caption-text">${text}</div></div>`);
  }
  const composition = (cuts: MotionEvent[]) => `<!doctype html><html lang="zh"><meta charset="utf-8"><title>交互工具精选</title><script src="gsap.min.js"></script>
<style>.evidence-focus{position:absolute;inset:0;transform-origin:center}.supplement-view{z-index:3}.supplement-source{z-index:5;background:${briefing ? '#dceff6' : usesEngineeringGrid ? 'var(--bg)' : '#101b22'}}${gridCss}${showcaseStyle}${usesEngineeringGrid ? engineeringGridStyle : briefing ? briefingStyle : ''}
${editorial ? `${editorialVisualStyle}#root{--cue-stage:${template!.palette.stage};--cue-paper:${template!.palette.stageText}}` : ''}
.viewport.playback{background:none;border-color:transparent}.viewport.stage-underlay{inset:-1px;width:auto;height:auto}
#zoom-${demoIndex}{transform-origin:${(target.x+target.width/2)*scale}px ${(target.y+target.height/2)*scale}px}
#target{left:${target.x*scale}px;top:${target.y*scale+((usesEngineeringGrid ? 493 : 523)-capture.viewport.height*scale)/2}px;width:${target.width*scale}px;height:${target.height*scale}px}
</style><div id="root" data-composition-id="showcase" data-width="720" data-height="1280" data-duration="${duration}">
${usesEngineeringGrid ? '<div class="dot-grid"></div><div class="frame-border"></div>' : ''}
<header class="masthead">技术演示精选 / 05</header>${markup.join('')}
<audio id="voice" class="clip" data-start="0" data-duration="${duration}" data-track-index="5" src="narration.mp3"></audio></div>
<script>const tl=gsap.timeline({paused:true});${tweens.join('')}${motionCutScript(cuts)}window.__timelines={showcase:tl};</script></html>`;
  await writeFile(join(directory, 'caption-timing.json'), JSON.stringify({ method: alignment, cues: karaoke.map(({text,start,end,glyphs}) => ({ text, start, end, glyphs })) }));
  if (governed) await checkEvidence(directory, fetched, capture, slots);
  const cropMotion = 'crop=580:440:70:380,';
  await writeFile(join(directory, 'index.html'), composition(plannedCuts));
  await notify('正在用 HyperFrames 按镜头时间表渲染。', 'hyperframes');
  await run(process.execPath, [entry, 'render', '--workers', '2', '--fps', '30', '--output', 'final.mp4'], 720_000);
  let visualTimeline: ReturnType<typeof summarizeVisualTimeline> | undefined;
  if (governed) {
    await notify('按口播字幕从头到尾检测画面停滞，不计字幕变色。', 'desktop_runtime');
    let freezes = await scanFreezes('final.mp4', duration, cropMotion);
    let repaired = false;
    if (!editorial && freezes.some(interval => interval.end - interval.start > maxVisualHold)) {
      const intervals = freezes.filter(interval => interval.end - interval.start > maxVisualHold);
      const correction = visualSlots.flatMap(slot => visualDetailCuts(slot, intervals));
      if (!correction.length) throw new Error('Long visual hold needs a new timed shot.');
      plannedCuts.push(...correction);
      plannedCuts.sort((a, b) => a.start - b.start);
      await notify('检测到超长停画，正在按实际停滞区间补镜头切换。', 'desktop_runtime', 'warning');
      await writeFile(join(directory, 'index.html'), composition(plannedCuts));
      await run(process.execPath, [entry, 'render', '--workers', '2', '--fps', '30', '--output', 'motion-repair.mp4'], 720_000);
      freezes = await scanFreezes('motion-repair.mp4', duration, cropMotion);
      await copyFile(join(directory, 'motion-repair.mp4'), join(directory, 'final.mp4'));
      repaired = true;
    }
    visualTimeline = summarizeVisualTimeline(cues, visualSlots, [...effects, ...plannedCuts].sort((a,b) => a.start-b.start), freezes, repaired);
    await writeFile(join(directory, 'visual-timeline.json'), JSON.stringify({ ...visualTimeline, ...(editorial ? { editorial } : {}) }, null, 2));
    const failed = freezes.find(interval => interval.end - interval.start > maxVisualHold);
    if (failed) throw new Error(`画面停滞超出质检阈值：${failed.start.toFixed(2)}–${failed.end.toFixed(2)} 秒。`);
  }
  await ffmpeg(['-i', 'final.mp4', '-vf', 'scale=360:640', '-c:v', 'libx264', '-c:a', 'aac', '-movflags', '+faststart', 'preview.mp4']);
  await notify(governed ? '正在复核素材与镜头绑定、画面完整性及首段字幕。' : '正在检查输出文件、首段字幕和画幅。', 'desktop_runtime');
  await ffmpeg(['-xerror', '-i', 'final.mp4', '-f', 'null', '-']);
  const evidenceEnd = snap(cues[cues.length - sections.at(-1)!.length].start);
  await run('ffmpeg', ['-hide_banner', '-i', 'final.mp4', '-vf',
    `trim=end=${evidenceEnd},crop=580:440:70:380,signalstats,metadata=mode=print:file=viewport-stats.txt`, '-an', '-f', 'null', '-']);
  const stats = await readFile(join(directory, 'viewport-stats.txt'), 'utf8');
  const contrast = [...stats.matchAll(/lavfi.signalstats.YMIN=(\d+)[^]*?lavfi.signalstats.YMAX=(\d+)/g)];
  if (contrast.length < Math.floor(evidenceEnd * 30) - 1 || contrast.some(([, low, high]) => Number(high) - Number(low) < 12)) {
    throw new Error('The rendered evidence viewport has missing or nearly uniform frames.');
  }
  const video = await probe('final.mp4');
  const stream = video.streams.find(item => item.codec_type === 'video');
  if (stream?.width !== 720 || stream.height !== 1280 || !video.streams.some(item => item.codec_type === 'audio') ||
    Math.abs(Number(video.format.duration) - duration) > .15) throw new Error('Rendered file failed the media gate.');
  const checked = governed ? await checkEvidence(directory, fetched, capture, slots) : undefined;
  if (materialRevision && (supplementalBindings.length !== 5 || new Set(supplements.map(asset => asset.sha256)).size !== 5)) {
    throw new Error('Five distinct supplemental shot bindings are required.');
  }
  const materialGate = checked && { ...checked, ...(materialRevision ? { supplementalCount: supplementalBindings.length } : {}) };
  const templateReceipt = template && { id: template.id, version: template.version, style: template.style, motion: template.motion,
    ...(usesEngineeringGrid ? { sourceSha256: githubV2TemplateSource.sha256 } : {}),
    caption: alignment === 'elevenlabs-character-timing' ? 'speaker-and-character-highlight' : 'speaker-and-cue-captions' };
  await writeFile(join(directory, 'script.txt'), narration);
  await writeFile(join(directory, 'subtitles.srt'), srt(cues));
  await writeFile(join(directory, 'sources.json'), JSON.stringify({ sources: interactiveShowcase.map((source, i) => ({ name: source.name, url: source.url, ...fetched[i], file: undefined, original: undefined })), capture, ...(governed ? { materialGate, slots, ...(materialRevision ? { supplementalBindings, baselineTaskId: materialRevision.baselineTaskId, libraryChecked: materialRevision.libraryChecked, libraryMatches: materialRevision.libraryMatches } : {}) } : {}) }, null, 2));
  await writeFile(join(directory, 'qa.json'), JSON.stringify({ duration, alignment, firstCue: cues[0], video, engine: 'HyperFrames 0.9.30', voice: voice.provenance, captionTiming: 'caption-timing.json', hookEnd: cues[0].end, dynamicEvidence: capture.url, ...(visualTimeline ? { visualTimeline } : {}), ...(editorial ? { editorial } : {}), ...(governed ? { materialGate, template: templateReceipt, skillRevision: selection.skillRevision, ...(materialRevision ? { supplementalBindings, narrationReused: Boolean(cachedVoice) } : {}) } : {}) }, null, 2));
  const roles = [['final_video', 'final.mp4', 'video', 'video/mp4'], ['preview', 'preview.mp4', 'video', 'video/mp4'],
    ['script', 'script.txt', 'report', 'text/plain'], ['subtitles', 'subtitles.srt', 'report', 'application/x-subrip'],
    ...(selection.templateVersion === '1.1.0' || governed ? [['caption_timing', 'caption-timing.json', 'report', 'application/json']] : []), ['sources', 'sources.json', 'report', 'application/json'], ['qa_report', 'qa.json', 'report', 'application/json']];
  const artifacts = await Promise.all(roles.map(async ([role, filename, kind, contentType]) => {
    const localFilePath = join(directory, filename);
    const bytes = await readFile(localFilePath);
    return { filename, kind, contentType, localFilePath, byteSize: bytes.length, metadata: { production: {
      role, recipeId: mixedSourceRecipe, recipeVersion: '1.0.0', dryRun: false,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      ...(kind === 'video' ? { width: role === 'preview' ? 360 : 720, height: role === 'preview' ? 640 : 1280, duration } : {})
    } } };
  }));
  return { artifact: artifacts[0], artifacts, eventMessage: '五源视频已完成原生渲染和媒体校验。', result: { duration, alignment, engine: 'hyperframes', dryRun: false, ...(visualTimeline ? { visualMotion: { ...visualTimeline.counts, maxVisualHold, status: 'passed' } } : {}), ...(governed ? { materialGate, template: templateReceipt } : {}) } };
}
