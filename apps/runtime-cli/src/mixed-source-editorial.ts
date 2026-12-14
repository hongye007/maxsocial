import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Capture, Evidence } from './mixed-source-evidence.js';
import type { Interval, MotionEvent, VisualSlot } from './mixed-source-motion.js';

type Cue = Interval & { text: string };
type Glyph = Interval;
type Rect = { x: number; y: number; width: number; height: number };
type RecordedOperation = {
  url: string; file: string; elapsed: number; actionOffset: number; resultOffset: number;
  viewport: { width: number; height: number }; position: Rect; resultBox: Rect; sourceSha256: string;
  before: { value: string; text: string }; after: { value: string; text: string };
};
type Source = {
  file: string; url: string; type: string; from?: number; to?: number; focus?: Rect;
};
type Shot = Interval & {
  cue: number; trigger: string; focus: string; mode: 'overview' | 'operation' | 'result' | 'use' | 'closing';
  source?: Source; value?: string; detail?: string;
};

const cueKeys = [
  '四个开源项目', '还能把代码调用画出来', '做技术内容或产品演示', 'Teardown', '打开外壳',
  '机械教学和设备讲解', 'Factory Skill', '加工时间', '产线规划和仿真教学', 'Anima',
  '多巴胺受体示意图', '看模型读数', 'Tinycharts', '标签已发送', '产品讲解或流程培训',
  'SeeCode', '跟着箭头', '带新人读代码', '欢迎点赞关注'
];

export function hasEditorialCuePlan(cues: Cue[]) {
  return cues.length === cueKeys.length && cues.every((cue, index) => cue.text.includes(cueKeys[index]));
}

const snap = (time: number) => Math.round(time * 30) / 30;

export async function readOfficialOperation(
  directory: string, subject: 'factory' | 'anima', duration: number
) {
  const operation = JSON.parse(await readFile(join(directory, subject + '-operation.json'), 'utf8')) as RecordedOperation;
  if (!Number.isFinite(duration) || operation.elapsed > duration + .1
    || operation.actionOffset <= 0 || operation.resultOffset < operation.actionOffset
    || operation.resultOffset >= operation.elapsed - .5 || operation.before.text === operation.after.text
    || operation.before.value === operation.after.value || !/^[a-f0-9]{64}$/.test(operation.sourceSha256)) {
    throw new Error('Invalid official operation evidence: ' + subject);
  }
  const inFrame = (rect: Rect) => rect.x >= 0 && rect.y >= 0 && rect.width > 0 && rect.height > 0
    && rect.x + rect.width <= operation.viewport.width && rect.y + rect.height <= operation.viewport.height;
  if (!inFrame(operation.position) || !inFrame(operation.resultBox)) throw new Error('Operation or result is outside the recorded frame: ' + subject);
  return { ...operation, offset: Math.max(duration - operation.elapsed, 0) };
}

type Operation = Awaited<ReturnType<typeof readOfficialOperation>>;

export function buildEditorialShots(
  cues: Cue[], timings: Glyph[], duration: number, evidence: Evidence[], capture: Capture,
  factory: Operation, anima: Operation, extras: { beeAlternative: Source; seeCodeSteps: Source; factoryOverview: Source; animaDetail: Source }
) {
  if (!hasEditorialCuePlan(cues)) throw new Error('Missing cue-specific visual plan.');
  let offset = 0;
  const glyphOffsets = cues.map(cue => {
    const start = offset;
    offset += Array.from(cue.text).length + 1;
    return start;
  });
  const shots: Shot[] = [];
  let cursor = 0;
  const starts = cues.map(cue => snap(cue.start));
  const stage = (cue: number, trigger: string, focus: string, mode: Shot['mode'], source?: Source, value?: string, detail?: string) => {
    const phraseIndex = cues[cue - 1].text.indexOf(trigger);
    if (trigger && phraseIndex < 0) throw new Error('Missing visual trigger in cue ' + cue + ': ' + trigger);
    const glyphIndex = glyphOffsets[cue - 1] + Array.from(cues[cue - 1].text.slice(0, phraseIndex)).length;
    const start = trigger ? snap(timings[glyphIndex]?.start) : cue === 1 ? 0 : starts[cue - 1];
    if (!Number.isFinite(start) || start < starts[cue - 1] - .04 || start >= cues[cue - 1].end || (shots.length && start <= cursor)) {
      throw new Error('Invalid narration-to-visual trigger in cue ' + cue + ': ' + trigger);
    }
    if (shots.length) shots[shots.length - 1].end = start;
    cursor = start;
    shots.push({ cue, trigger, focus, mode, source, value, detail, start, end: duration });
  };
  const video = (index: number, from: number, to: number): Source => ({
    file: evidence[index].file, url: evidence[index].origin, type: index === 3 ? '官方网页实录' : '官方演示动画',
    from, to: Math.min(to, evidence[index].duration)
  });
  const still = (index: number): Source => ({
    file: evidence[index].file, url: evidence[index].origin, type: '官方示意图'
  });
  const operation = (op: Operation, mode: 'action' | 'result'): Source => {
    const rect = mode === 'action' ? op.position : op.resultBox;
    return {
      file: op.file, url: op.url, type: '官方样例实录',
      from: op.offset + (mode === 'action' ? Math.max(.12, op.actionOffset - .25) : op.resultOffset),
      to: op.offset + (mode === 'action' ? op.resultOffset + .13 : op.elapsed - .10),
      focus: { x: rect.x / op.viewport.width, y: rect.y / op.viewport.height,
        width: rect.width / op.viewport.width, height: rect.height / op.viewport.height }
    };
  };
  const factoryReading = (line: string) => /([\d,]+) motors\/day, bottleneck (.+)/.exec(line);
  const before = factoryReading(factory.before.text);
  const after = factoryReading(factory.after.text);
  if (!before || !after) throw new Error('Cannot read the forecast from the official Factory Skill sample.');
  const tinyFocus = (rect: Rect) => ({ x: rect.x / capture.viewport.width, y: rect.y / capture.viewport.height,
    width: rect.width / capture.viewport.width, height: rect.height / capture.viewport.height });
  const tinyResult: Source = { file: 'capture-after.png', url: capture.url, type: '网页实录结果',
    ...(capture.resultTarget ? { focus: tinyFocus(capture.resultTarget) } : {}) };
  const uses = '技术内容 · 产品演示';

  stage(1, '', '四个开源项目', 'overview', undefined, 'Teardown · Factory Skill · Anima · SeeCode');
  stage(1, '一个交互图表工具', '一个交互图表工具', 'overview', undefined, 'Tinycharts');
  stage(2, '', '拆机器', 'overview', video(0, .20, 1.68));
  stage(2, '模拟产线', '模拟产线', 'overview', video(1, 1, 3.75));
  stage(2, '讲生物机制', '讲生物机制', 'overview', operation(anima, 'result'));
  stage(2, '演示业务流程', '演示业务流程', 'overview', video(3, .40, 3.1));
  stage(2, '还能把代码调用', '画出代码调用', 'overview', video(4, .65, 3.1));
  stage(3, '', '技术内容', 'use', video(0, 1.3, 3.2), '拆解结构，讲清原理');
  stage(3, '产品演示', '产品演示', 'use', video(3, .4, 2.3), '展示操作和状态变化');

  stage(4, '', '三维机械拆解', 'overview', video(0, 3.65, 5.48));
  stage(5, '', '机械蜜蜂', 'overview', video(0, 4.36, 5.48));
  stage(5, '打开外壳', '打开外壳', 'operation', video(0, 0, 1.54));
  stage(5, '里面的零件', '观察内部零件', 'result', video(0, 1.54, 3.88));
  stage(6, '', '机械教学 · 设备讲解', 'use', extras.beeAlternative);

  stage(7, '', '三维产线模拟', 'overview', video(1, .35, 4.6));
  stage(8, '', '修改工位参数', 'operation', operation(factory, 'action'),
    '冲压工位 · 加工时间', factory.before.value + ' 秒 → ' + factory.after.value + ' 秒');
  stage(8, '对比产量', '对比仿真结果', 'result', operation(factory, 'result'),
    before[1] + ' → ' + after[1] + ' 台／天', '瓶颈 ' + before[2] + ' → ' + after[2]);
  stage(9, '', '产线规划 · 仿真教学', 'use', extras.factoryOverview);

  stage(10, '', '带出处的交互图', 'overview', operation(anima, 'result'), '受体信号模型');
  stage(10, '带出处', '带出处的模型', 'overview', extras.animaDetail, '官方示意图 · 原页面附来源');
  stage(11, '', '多巴胺受体示意图', 'overview', still(2), 'D1 / D2 信号');
  stage(12, '', '官方交互案例', 'overview', operation(anima, 'action'));
  stage(12, '切换条件', '切换模型条件', 'operation', operation(anima, 'action'), '开启 D2 阻断条件');
  stage(12, '看模型读数', '观察读数变化', 'result', operation(anima, 'result'),
    anima.before.text.split(' · ').at(-1) + ' → ' + anima.after.text.split(' · ').at(-1), '官方示例的模型读数');
  stage(12, '适合科普作者', '科普作者 · 生物老师', 'use', operation(anima, 'result'));

  stage(13, '', '手绘交互图表', 'overview', video(3, .05, Math.max(.7, capture.clickOffset - .1)), '一次展示一个环节');
  stage(13, '手绘交互图表', '手绘流程', 'overview', { file: 'capture-before.png', url: capture.url, type: '官方网页实录' });
  stage(14, '', '退货案例', 'overview', video(3, .12, Math.max(.65, capture.clickOffset - .25)), '表单已发送');
  stage(14, '点一下下一步', '点击 Next step', 'operation', {
    ...video(3, Math.max(0, capture.clickOffset - .19), capture.clickOffset + .90), focus: tinyFocus(capture.target)
  });
  stage(14, '标签已发送', '实际状态变化', 'result', tinyResult, '表单已发送 → 标签已发送');
  stage(15, '', '产品讲解 · 流程培训', 'use', tinyResult);

  stage(16, '', '软件调用动画', 'overview', video(4, .05, 3.25));
  stage(16, '调用顺序', '按顺序展示调用', 'overview', video(4, 3.25, 6.5));
  stage(17, '', '沿箭头逐步追踪', 'operation', extras.seeCodeSteps, 'Client → API → Cache');
  stage(17, '哪些模块', '模块怎样交接', 'result', video(4, 4.1, 6.55), '缓存未命中时继续读取数据库');
  stage(18, '', '架构讲解 · 带新人读代码', 'use', extras.seeCodeSteps);

  stage(19, '', '你想先试试哪一个？', 'closing', undefined, uses);
  stage(19, '欢迎点赞关注', '欢迎点赞关注', 'closing', undefined, '我们下期见');
  return shots;
}

const html = (text: string) => text.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export const editorialVisualStyle = `
#root{--cue-stage:#172b34;--cue-paper:#dceff6;--cue-ink:#142b3a;--cue-value:#b5f37a}
.editorial-stage{position:absolute;left:44px;top:341px;width:632px;height:525px;overflow:hidden;background:none;border:1px solid transparent;border-radius:12px}
.editorial-stage video,.editorial-stage img{position:absolute;left:0;top:0;width:630px;height:401px;object-fit:contain;background:var(--cue-stage)}
.editorial-stage .editorial-text{position:absolute;inset:0;background:var(--cue-stage);color:var(--cue-paper);display:grid;align-content:center;gap:19px;padding:54px}
.editorial-stage .editorial-text b{font-size:55px;line-height:1.2}
.editorial-stage .editorial-text p{font-size:29px;line-height:1.35;margin:0}
.editorial-stage .editorial-note{position:absolute;top:401px;left:0;right:0;bottom:0;display:grid;align-content:center;gap:4px;padding:12px 25px;background:var(--cue-stage);color:var(--cue-paper);border-top:1px solid #547580}
.editorial-note strong{font-size:28px;line-height:1.17}
.editorial-note span{font-size:22px;line-height:1.2;color:var(--cue-paper)}
.editorial-note[data-mode="result"] strong,.editorial-note[data-mode="operation"] strong{color:var(--cue-value)}
.editorial-note small{font-size:17px;line-height:1.15}
.editorial-outline{position:absolute;pointer-events:none;border:3px solid var(--cue-value);border-radius:7px;box-shadow:0 0 0 2px #172b34}
`;

export async function stageEditorialVisuals(
  shots: Shot[], ffmpeg: (args: string[]) => Promise<unknown>,
  timed: (id: string, start: number, end: number, track: number, classes?: string) => string,
  probe: (file: string) => Promise<{ streams: Array<{ codec_type: string; width?: number; height?: number }> }>
) {
  const markup: string[] = [];
  const slots: VisualSlot[] = [];
  const effects: MotionEvent[] = [];
  for (const [index, shot] of shots.entries()) {
    const { start, end, source } = shot;
    const id = 'editorial-' + index;
    const parts: string[] = [];
    if (source) {
      let stillFrame = source.file;
      if (source.from !== undefined && source.to !== undefined) {
        const length = source.to - source.from;
        if (length <= 0) throw new Error('No recorded material for ' + shot.focus);
        await ffmpeg(['-ss', String(source.from), '-t', String(length), '-i', source.file, '-an', '-vf',
          `setpts=${(end - start) / length}*PTS,fps=30,tpad=stop_mode=clone:stop_duration=0.15`,
          '-t', String(end - start + .06), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', id + '.mp4']);
        stillFrame = id + '.png';
        await ffmpeg(['-i', id + '.mp4', '-frames:v', '1', '-update', '1', stillFrame]);
        parts.push(`<video ${timed(id + '-video', start, end, 2, 'editorial-media')} src="${id}.mp4" muted></video>`);
      }
      parts.unshift(`<img ${timed(id + '-still', start, end, 1, 'editorial-media')} src="${html(stillFrame)}" alt="">`);
      if (source.focus && shot.mode !== 'overview' && shot.mode !== 'use') {
        const stream = (await probe(source.file)).streams.find(item => item.codec_type === 'video');
        if (!stream?.width || !stream.height) throw new Error('Cannot place highlight on ' + shot.focus);
        const fitted = Math.min(630 / stream.width, 401 / stream.height);
        const w = stream.width * fitted, h = stream.height * fitted;
        const box = source.focus;
        parts.push(`<i ${timed(id + '-outline', start, end, 9, 'editorial-outline')} style="left:${(630-w)/2+box.x*w-4}px;top:${(401-h)/2+box.y*h-4}px;width:${box.width*w+8}px;height:${box.height*h+8}px"></i>`);
      }
      parts.push(`<div ${timed(id + '-note', start, end, 8, 'editorial-note')} data-mode="${shot.mode}"><strong>${html(shot.focus)}</strong>${shot.value ? `<span>${html(shot.value)}</span>` : ''}<small>${html(shot.detail ?? source.type)}</small></div>`);
    } else {
      parts.push(`<div ${timed(id + '-card', start, end, 8, 'editorial-text')}><b>${html(shot.focus)}</b><p>${html(shot.value ?? '')}</p></div>`);
    }
    // The stage is geometry only. HyperFrames times its media and content independently.
    markup.push(`<div class="editorial-stage">${parts.join('')}</div>`);
    slots.push({ id, start, end, kind: source?.from === undefined ? 'still' : 'animation' });
    effects.push({ target: id, kind: shot.mode === 'result' ? 'result_highlight' : shot.mode === 'operation' ? 'operation_focus' : 'cue_cut',
      start, end: start });
  }
  return { markup, slots, effects };
}
