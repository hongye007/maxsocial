import { skillRepository } from './skill-releases.js';
export const mixedSourceCapability = 'mixed_source_video_v1';
export const mixedSourceRecipe = 'mixed-source-video';

export const interactiveShowcase = [
  { name: 'Teardown', url: 'https://github.com/elvarofficial/teardown', media: 'https://raw.githubusercontent.com/elvarofficial/teardown/HEAD/docs/bee.gif', narration: '先看 Teardown。机械蜜蜂的外壳被移开。内部零件的位置，一下就看清了。先看各部分在哪里，再顺着连接理解它们怎么配合。' },
  { name: 'Factory Skill', url: 'https://github.com/AirsupHQ/factory-skill', media: 'https://raw.githubusercontent.com/AirsupHQ/factory-skill/HEAD/.github/assets/hero.gif', narration: '再看 Factory Skill。工厂仿真运行时，右边会显示吞吐量。比较工序，就能找出瓶颈。哪怕其他工位还有空余，整条线依然会被最慢的一步拖住。' },
  { name: 'Anima', url: 'https://github.com/Garinmckayl/anima', media: 'https://raw.githubusercontent.com/Garinmckayl/anima/HEAD/assets/thumbs/dopamine-receptors.png', narration: 'Anima 把教学模型画成交互图。这张官方示意图展示的是受体模型。图上把条件和模型读数摆在一起，便于理解每项指标的含义。' },
  { name: 'Tinycharts', url: 'https://april-zhu.com/tinycharts', narration: '来看 Tinycharts。点击下一步。退货流程从提交表单，推进到批准和发送标签。一次只看一个状态，这张流程图就容易读了。' },
  { name: 'SeeCode', url: 'https://github.com/Aryanutkarsh/SeeCode', media: 'https://raw.githubusercontent.com/Aryanutkarsh/SeeCode/HEAD/docs/screenshots/gifs/sequence.gif', narration: '最后是 SeeCode。看调用沿着箭头走，就能知道一次请求经过哪些模块。交接发生在哪里，沿着调用顺序就能找到。' },
] as const;

export function isInteractiveShowcase(prompt: string) {
  const urls = prompt.match(/https?:\/\/[^\s，。；、<>)\]]+/gi) ?? [];
  if (urls.length) {
    const unique = new Set(urls.map(url => url.replace(/\/$/, '').toLowerCase()));
    return unique.size === 5 && interactiveShowcase.every(source => unique.has(source.url.toLowerCase()));
  }
  return interactiveShowcase.every(source => prompt.toLowerCase().includes(source.name.toLowerCase()));
}

export const showcaseOpening = '拆开这只机械蜜蜂。零件怎么动，一眼就懂。接下来看五种真实演示。';
export const showcaseClosing = '下一次讲复杂系统，先选一个动作，再展示结果。';
export const showcaseNarration = [showcaseOpening, ...interactiveShowcase.map(source => source.narration), showcaseClosing]
  .flatMap(section => section.match(/[^。]+。/g) ?? [section]).join(' ');

export const mixedSourcePinnedNarrationCapability = 'mixed_source_pinned_narration_v1';
export const githubV2TemplateSource = {
  sha256: '6bafce796c0fff97b775db1ac3a4392f164f1815aa0f32274a9fb04b6f37dc2a'
} as const;

export const mixedSourceEvidenceCapability = 'mixed_source_evidence_v1';
export const mixedSourceMaterialPolicy = {
  id: 'material-evidence@1.0.0',
  skillRevision: skillRepository.commit,
  checks: ['official-source', 'typed-evidence', 'capture-change', 'rights-record', 'source-integrity', 'timeline-binding']
} as const;

export const mixedSourceTemplates = [
  {
    id: 'engineering-grid-showcase', version: '1.0.0', name: '工程网格 · 项目精选',
    style: 'engineering-grid', motion: 'title-mark',
    palette: { background: '#DCEFF6', text: '#183747', accent: '#197F86', stage: '#0B151E', stageText: '#F5FBF5' },
    source: githubV2TemplateSource,
    fit: '使用 GitHub V2 原模板的工程网格、项目标题标记和浏览器演示舞台。按项目逐一展开，保留来源，适配 9:16。'
  },
  {
    id: 'mixed-source-briefing', version: '1.0.0', name: '浅色技术简报',
    style: 'ice-blue-grid', motion: 'outline-and-sweep',
    palette: { background: '#DCEFF6', text: '#142B3A', accent: '#17645A', stage: '#172B34', stageText: '#F5FBF5' },
    fit: '适合同时讲解多个软件或交互项目，浅蓝工程网格、深色证据区、章节下划线展开，点击处描边提示，保留界面全貌'
  },
  {
    id: 'mixed-source-showcase', version: '1.2.0', name: '混合来源精选',
    style: 'dark-stage', motion: 'title-rise-and-punch-in',
    palette: { background: '#101B22', text: '#F5FBF5', accent: '#92F9BB', stage: '#233636', stageText: '#F5FBF5' },
    fit: '适合靠机械、三维或深色素材制造开场冲击，深色演示舞台、标题轻抬、点击处局部放大和高亮'
  }
] as const;

export const evidenceShowcaseSections = [
  '拆开这只机械蜜蜂。看看五个项目如何把复杂关系讲清楚。',
  interactiveShowcase[0].narration,
  interactiveShowcase[1].narration,
  'Anima 用模型讲生物机制。这张官方静帧展示了多巴胺受体示意，适合用来说明模型里有哪些对象。',
  '来看 Tinycharts。点击下一步。画面从表单已发送切到标签已发送。一次只看一个状态，这张流程图就容易读了。',
  interactiveShowcase[4].narration,
  showcaseClosing
];

export function mixedSourceNarrationCues(sections: readonly string[]) {
  return sections.map(section => section.match(/[^。]+(?:。|$)/g)?.map(line => line.trim()).filter(Boolean) ?? []);
}
export function mixedSourceNarration(sections: readonly string[]) {
  return mixedSourceNarrationCues(sections).flat().join(' ');
}
export const evidenceShowcaseNarration = mixedSourceNarration(evidenceShowcaseSections);

export const mixedSourceMaterialRevisionCapability = 'mixed_source_material_revision_v1';

export const mixedSourceSupplements = [
  { label: '官方示例 · 机械章鱼', url: 'https://raw.githubusercontent.com/elvarofficial/teardown/HEAD/docs/octopus.gif', kind: 'official_animation',
    use: '与机械蜜蜂区分，放在解释机械拆解的段落，作为另一个官方例子。' },
  { label: '官方示例 · 电机产线', url: 'https://raw.githubusercontent.com/AirsupHQ/factory-skill/HEAD/.github/assets/ebike-motors.jpg', kind: 'official_still',
    use: '用于说明工位和产线布局，原动画用于说明产量和瓶颈。' },
  { label: '官方细节图 · 多巴胺', url: 'https://raw.githubusercontent.com/Garinmckayl/anima/HEAD/assets/shorts/dopa.jpg', kind: 'official_still',
    use: '和原受体静帧搭配，解释模型对象；两张均标静帧。' },
  { label: '实录结果 · 标签已发送', url: 'https://april-zhu.com/tinycharts/draw/refunds.html', kind: 'capture_still',
    use: '放在按钮操作之后，保留结果状态的清晰静帧。' },
  { label: '官方演示 · 调用逐步展开', url: 'https://raw.githubusercontent.com/Aryanutkarsh/SeeCode/HEAD/docs/features/step.gif', kind: 'official_animation',
    use: '用于说明看调用顺序时怎样逐步推进。' }
] as const;

export type MixedSourceMaterialRevision = {
  baselineTaskId: string;
  baselineHashes: string[];
  libraryChecked: number;
  libraryMatches: number;
  libraryPins: { sourceIndex: number; versionId: string; sha256: string; byteSize: number }[];
  shots: { sourceIndex: number; cue: number; gap: string }[];
};
