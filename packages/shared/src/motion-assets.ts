import { z } from 'zod';
import { motionChainChoiceSchema, motionGraphicChoiceSchema } from './motion-narrative.js';

export const motionAssetVersion = '1.0.0';
export const motionAssetIds = [
  // Existing 15 (preserved for full backward compatibility)
  'focus-region', 'guide-to-target', 'state-change', 'reveal-result',
  'step-relay', 'branch-return', 'before-after', 'paired-compare',
  'handdraw-circle', 'handdraw-underline', 'number-lock', 'line-chart',
  'category-map', 'object-relay', 'camera-handoff',
  // New 15 (expanding to 6 categories × 30 commercial semantic motions)
  'loupe-magnify', 'callout-pin',
  'text-highlight-sweep', 'kinetic-title-stack', 'quote-unveil', 'keyword-stamp', 'typewriter-cursor',
  'bar-race-compare', 'metric-ring', 'milestone-timeline',
  'checklist-tick', 'pros-cons-split', 'deck-fan-overview', 'card-strip-sweep',
  'depth-push', 'pip-dock', 'wipe-transition',
  'row-embed', 'diagonal-sweep', 'logo-flip-reveal', 'voice-prompt-send', 'blinds-slice-transition',
  'pain-stack-chaos', 'orbit-ring-bloom', 'drag-drop-handoff', 'strikethrough-pivot',
  // Motion Engine v2 (5 flagship choreography & themeable Lottie assets -> 46 total)
  'multi-waypoint-camera', 'flip-layout-morph', 'shape-morph-evolution', 'spatial-25d-stage', 'lottie-theme-accent'
] as const;

export const motionCategories = [
  ['focus', '聚焦与引导', 'Focus & guide'],
  ['typography', '文字与金句', 'Typography & quotes'],
  ['data', '数据与图表', 'Numbers & charts'],
  ['process', '流程与结构', 'Process & structure'],
  ['compare', '对比与状态', 'Compare & state'],
  ['camera', '镜头与转场', 'Camera & transitions']
] as const;

export const motionMediumTags = [
  ['screen', '界面录屏', 'UI & screen'],
  ['text', '文字排版', 'Typography'],
  ['data', '数据图表', 'Data & chart'],
  ['flow', '流程结构', 'Flow & diagram'],
  ['photo', '图片摄影', 'Photo & visual'],
  ['dual', '双素材对比', 'Dual evidence']
] as const;

export const motionEnergyTags = [
  ['calm', '克制静谧', 'Calm'],
  ['crisp', '精准利落', 'Crisp'],
  ['punchy', '高能冲击', 'Punchy']
] as const;

export const motionRoleTags = [
  ['hook', '开场钩子', 'Hook'],
  ['emphasis', '重点强调', 'Emphasis'],
  ['explain', '因果推导', 'Explain'],
  ['proof', '证据核验', 'Evidence'],
  ['closing', '结论收束', 'Closing']
] as const;

export const motionFamilies = [
  ['all', '全部动效', 'All motions'],
  ['focus', '聚焦与引导', 'Focus & guide'],
  ['typography', '文字与金句', 'Typography & quotes'],
  ['data', '数据与图表', 'Numbers & charts'],
  ['process', '流程与结构', 'Process & structure'],
  ['compare', '对比与状态', 'Compare & state'],
  ['camera', '镜头与转场', 'Camera & transitions']
] as const;

export type MotionCategoryId = typeof motionCategories[number][0];
export type MotionMediumTag = typeof motionMediumTags[number][0];
export type MotionEnergyTag = typeof motionEnergyTags[number][0];
export type MotionRoleTag = typeof motionRoleTags[number][0];

type Label = readonly [string, string];
export type MotionAsset = {
  id: typeof motionAssetIds[number];
  version: typeof motionAssetVersion;
  category: MotionCategoryId;
  family?: MotionCategoryId;
  tags: {
    medium: readonly MotionMediumTag[];
    energy: MotionEnergyTag;
    role: readonly MotionRoleTag[];
  };
  name: Label;
  purpose: Label;
  objects: Label;
  trigger: Label;
  reading: Label;
  requires: readonly string[];
  enterSeconds: number;
  minimumReadSeconds: number;
  sample: string;
};

const entries: Array<Omit<MotionAsset, 'version' | 'sample' | 'family'>> = [
  // 1. Focus & guide (6)
  {
    id: 'focus-region', category: 'focus',
    tags: { medium: ['screen', 'photo'], energy: 'crisp', role: ['emphasis', 'proof'] },
    name: ['局部聚焦', 'Local focus'],
    purpose: ['柔暗周边并落定光学角标，让观众立刻找到所讲控件或关键区。', 'Dim surroundings with damped corner marks to isolate the spoken region.'],
    objects: ['输入框、按钮、日志行、主体区域', 'Inputs, buttons, log lines, focal regions'],
    trigger: ['讲到目标时柔暗聚光并收拢角标，读完优雅撤去。', 'Dim and lock corners at the spoken reference; release smoothly after reading.'],
    reading: ['周围略暗，目标稳健微浮；绝不反复缩放晃动。', 'Keep the target rock-steady for reading; never pulse or loop zoom.'],
    requires: ['target'], enterSeconds: .3, minimumReadSeconds: 1
  },
  {
    id: 'guide-to-target', category: 'focus',
    tags: { medium: ['screen', 'flow'], energy: 'crisp', role: ['emphasis', 'explain'] },
    name: ['指引到目标', 'Guide to target'],
    purpose: ['用优雅贝塞尔弧线从留白出发，在操作前把视线交给真实目标。', 'Sweep a smooth Bezier guide from nearby whitespace to the real target.'],
    objects: ['点击目标、菜单、操作入口', 'Click targets, menus, entry points'],
    trigger: ['弧线在真实点击前变速抵达并停稳。', 'Arrive smoothly before the recorded click and settle.'],
    reading: ['始终从邻近留白起笔，避开正文与字幕区。', 'Start in open whitespace without covering text or captions.'],
    requires: ['target'], enterSeconds: .38, minimumReadSeconds: 1
  },
  {
    id: 'handdraw-circle', category: 'focus',
    tags: { medium: ['screen', 'text', 'data'], energy: 'crisp', role: ['emphasis'] },
    name: ['手绘圈注', 'Drawn circle'],
    purpose: ['以变速运笔和笔锋粗细变化，在关键词或数字外圈出重点。', 'Draw an organic variable-velocity ink loop around a key figure or phrase.'],
    objects: ['核心数字、关键词、按钮、结果区', 'Key numbers, phrases, buttons, results'],
    trigger: ['讲到重点词时顺滑起笔圈出，留足阅读后淡收。', 'Sweep on spoken emphasis and hold cleanly before releasing.'],
    reading: ['圈线留在目标外围，不遮字、不抖动。', 'Keep the stroke outside the text with clean readability.'],
    requires: ['target'], enterSeconds: .45, minimumReadSeconds: 1
  },
  {
    id: 'handdraw-underline', category: 'focus',
    tags: { medium: ['text', 'screen'], energy: 'calm', role: ['emphasis'] },
    name: ['手绘划线', 'Drawn underline'],
    purpose: ['沿一句话或一行数据底边流畅行笔，安静强调核心论点。', 'Trace a natural calligraphic underline beneath a spoken phrase or metric.'],
    objects: ['短句、财报摘要、日志、数据行', 'Short lines, excerpts, logs, data rows'],
    trigger: ['随重点词流畅划出，稳定停留供阅读。', 'Draw with the key phrase and settle steadily.'],
    reading: ['沿底边走笔，不遮挡字符下沿，不反复闪烁。', 'Stay clear of descenders without repeated flashing.'],
    requires: ['target'], enterSeconds: .38, minimumReadSeconds: 1
  },
  {
    id: 'loupe-magnify', category: 'focus',
    tags: { medium: ['screen', 'photo'], energy: 'crisp', role: ['proof', 'emphasis'] },
    name: ['细节放大镜', 'Detail loupe'],
    purpose: ['从原位平滑浮起局部放大镜，看清小字、图标或微距细节。', 'Float a smooth optical magnifier over small UI details or fine print.'],
    objects: ['小字参数、微距产品细节、界面局部', 'Fine print, product details, dense UI controls'],
    trigger: ['讲到细微处时平滑浮现，细引线锚定原位。', 'Spring open on detail callout while keeping its source anchor visible.'],
    reading: ['不丢弃全局位置关系，放大后保持绝对静止。', 'Preserve spatial context and hold steady once magnified.'],
    requires: ['target'], enterSeconds: .42, minimumReadSeconds: 1.3
  },
  {
    id: 'callout-pin', category: 'focus',
    tags: { medium: ['screen', 'photo'], energy: 'crisp', role: ['explain', 'emphasis'] },
    name: ['编号引线标注', 'Callout pin'],
    purpose: ['说明书级锚点 + 折线引出极简标签，精准拆解产品结构。', 'Anchor a numbered pin with a crisp leader line and label in the margin.'],
    objects: ['硬件结构、软件功能区、界面要素', 'Hardware parts, UI regions, diagrams'],
    trigger: ['锚点落定后折线匀速引出，标签随后轻滑显现。', 'Lock pin, draw leader line, then reveal the margin label.'],
    reading: ['引线横平竖直、标签落在留白区，互不交叉。', 'Keep leaders crisp and labels clear of the subject.'],
    requires: ['target'], enterSeconds: .42, minimumReadSeconds: 1.2
  },

  // 2. Typography & quotes (5)
  {
    id: 'text-highlight-sweep', category: 'typography',
    tags: { medium: ['text', 'screen'], energy: 'calm', role: ['emphasis', 'proof'] },
    name: ['荧光笔划读', 'Highlight sweep'],
    purpose: ['随口播重音从左向右丝滑扫过半透明底色带，引导阅读原文。', 'Sweep a translucent highlighter band smoothly across key text on spoken stress.'],
    objects: ['文档原文、新闻段落、核心条款', 'Document excerpts, news copy, key clauses'],
    trigger: ['口播念到关键句时平滑扫过，不遮挡文字对比度。', 'Sweep in sync with narration while keeping crisp text contrast.'],
    reading: ['每屏最多高亮 1–2 句，让视线有明确落点。', 'Highlight 1–2 phrases per view so the eye lands cleanly.'],
    requires: ['target'], enterSeconds: .4, minimumReadSeconds: 1.2
  },
  {
    id: 'kinetic-title-stack', category: 'typography',
    tags: { medium: ['text'], energy: 'punchy', role: ['hook', 'closing'] },
    name: ['逐行动能大字', 'Kinetic title stack'],
    purpose: ['遮罩裁切逐行错位滑入，重音行强对比点亮，打造高能开场钩子。', 'Reveal stacked headline lines through masked slides with accented emphasis.'],
    objects: ['开场结论、观点短句、章节大标题', 'Opening hooks, bold theses, chapter titles'],
    trigger: ['随前 3 秒口播节奏逐行错位落定。', 'Stagger line reveals to match the opening cadence.'],
    reading: ['单屏不超过 3 行，短句直给结论。', 'Keep to 3 crisp lines so every word lands immediately.'],
    requires: ['target'], enterSeconds: .35, minimumReadSeconds: 1.2
  },
  {
    id: 'quote-unveil', category: 'typography',
    tags: { medium: ['text', 'photo'], energy: 'calm', role: ['closing', 'emphasis'] },
    name: ['金句引文揭幕', 'Quote unveil'],
    purpose: ['竖向细线先落位，再柔缓显影核心金句与出处，克制有余韵。', 'Draw an editorial rule first, then softly unveil the quote and attribution.'],
    objects: ['人物语录、书摘金句、复盘洞察', 'Quotes, book excerpts, editorial insights'],
    trigger: ['进入总结或金句停顿时舒缓展开。', 'Unveil gently during reflective or closing beats.'],
    reading: ['四周留足呼吸空间，保持充足留读时长。', 'Leave generous whitespace and hold long enough to read comfortably.'],
    requires: ['target'], enterSeconds: .5, minimumReadSeconds: 1.6
  },
  {
    id: 'keyword-stamp', category: 'typography',
    tags: { medium: ['text', 'photo'], energy: 'punchy', role: ['hook', 'emphasis', 'closing'] },
    name: ['关键词落印', 'Keyword stamp'],
    purpose: ['短促阻尼落定并带微弱压感，给核心判断或反常识观点定调。', 'Land a decisive keyword mark with crisp damped weight.'],
    objects: ['核心结论词、标签定调、反转观点', 'Verdicts, thesis stamps, contrarian callouts'],
    trigger: ['在口播重音拍点果断落印并立刻稳住。', 'Strike cleanly on the vocal accent and lock without bounce.'],
    reading: ['只用于 2–6 字高浓缩关键词，避免滥用。', 'Reserve for 2–6 character focal verdicts.'],
    requires: ['target'], enterSeconds: .28, minimumReadSeconds: 1
  },
  {
    id: 'typewriter-cursor', category: 'typography',
    tags: { medium: ['text', 'screen'], energy: 'crisp', role: ['hook', 'explain'] },
    name: ['精确键入光标', 'Precision cursor'],
    purpose: ['以真实敲击节奏逐字显现提示词、命令或核心设问，紧跟稳定光标。', 'Type out prompts, commands, or opening questions with a crisp cursor.'],
    objects: ['AI 提示词、命令行、代码片段、开场设问', 'Prompts, CLI commands, snippets, questions'],
    trigger: ['配合提问或指令演示逐字键入，结束后光标轻停。', 'Reveal character by character, then rest the cursor cleanly.'],
    reading: ['单次不超过一行短句，确保在留读期内完整读完。', 'Keep to one concise line so viewers finish reading easily.'],
    requires: ['target'], enterSeconds: .45, minimumReadSeconds: 1.2
  },

  // 3. Numbers & charts (5)
  {
    id: 'number-lock', category: 'data',
    tags: { medium: ['data', 'text'], energy: 'crisp', role: ['proof', 'emphasis'] },
    name: ['数字锁定', 'Number lock'],
    purpose: ['逐位垂直滑入直接锁定口播可核验的最终数值，绝不伪造中间值。', 'Roll verified final digits cleanly into place without counting fake intermediates.'],
    objects: ['真实营收、增长率、性能带宽、规模指标', 'Verified revenue, growth, bandwidth, scale metrics'],
    trigger: ['讲到数字时短促逐位滑入，锁定后稳定留读。', 'Resolve final digits on the spoken figure and hold steady.'],
    reading: ['只展示口播或材料可核验的真实数值与单位。', 'Display only verified values and units supported by evidence.'],
    requires: ['graphic:number'], enterSeconds: .45, minimumReadSeconds: 1.5
  },
  {
    id: 'line-chart', category: 'data',
    tags: { medium: ['data'], energy: 'crisp', role: ['proof', 'explain'] },
    name: ['动态折线图', 'Progressive line chart'],
    purpose: ['让真实连续数据随讲解逐段缓动延展，关键拐点带注记标定。', 'Extend a verified data curve segment by segment with inflection callouts.'],
    objects: ['财报趋势、季度增长、时间序列数据', 'Financial trends, quarterly growth, time series'],
    trigger: ['每个数据节点随对应口播出现并点亮标注。', 'Reveal each point and callout on its spoken reference.'],
    reading: ['没有真实连续数值就跳过，严禁编造曲线。', 'Skip if no real series exists; never fabricate curves.'],
    requires: ['graphic:line'], enterSeconds: .6, minimumReadSeconds: 2
  },
  {
    id: 'bar-race-compare', category: 'data',
    tags: { medium: ['data'], energy: 'crisp', role: ['proof', 'emphasis'] },
    name: ['对比柱状图', 'Comparison bars'],
    purpose: ['多组真实指标临界阻尼同步伸展，胜出项以主题强调色清晰拉开差距。', 'Grow comparison bars with damped springs, highlighting the leading value.'],
    objects: ['性能跑分、市场份额、多方案数据对比', 'Benchmarks, market share, metric comparisons'],
    trigger: ['讲到各项数据时依次伸展并在终点锁定数值。', 'Extend bars in sequence and lock final figures cleanly.'],
    reading: ['所有柱长严格按真实数值比例缩放，不夸大视觉差。', 'Scale bar lengths strictly proportionally to real figures.'],
    requires: ['target'], enterSeconds: .5, minimumReadSeconds: 1.6
  },
  {
    id: 'metric-ring', category: 'data',
    tags: { medium: ['data'], energy: 'calm', role: ['proof', 'closing'] },
    name: ['占比环形推进', 'Metric ring'],
    purpose: ['高精度圆弧 `outExpo` 顺滑推进，中心齐平数字同步锁定占比结构。', 'Sweep a precision progress arc smoothly while locking the central ratio.'],
    objects: ['占比结构、完成率、毛利率、留存率', 'Share ratios, completion rates, margins'],
    trigger: ['讲到百分比结构时平滑推进至目标刻度并定格。', 'Sweep cleanly to the verified percentage and hold.'],
    reading: ['仅用于 0–100% 真实占比，避免用于非比例指标。', 'Use strictly for real 0–100% shares.'],
    requires: ['target'], enterSeconds: .55, minimumReadSeconds: 1.4
  },
  {
    id: 'milestone-timeline', category: 'data',
    tags: { medium: ['data', 'flow'], energy: 'calm', role: ['explain', 'closing'] },
    name: ['里程碑时间轴', 'Milestone timeline'],
    purpose: ['细脊线随时间轴流畅生长，关键年份与事件节点依次弹性亮起。', 'Grow a clean chronological spine while lighting milestones in order.'],
    objects: ['品牌演进、产品迭代史、事件时间线', 'Brand history, release milestones, chronologies'],
    trigger: ['随口播推进脊线长度并依次点亮当前阶段。', 'Advance the spine with narration and emphasize the active era.'],
    reading: ['单屏控制 3–4 个关键节点，保证每段说明易读。', 'Limit to 3–4 milestones per view for clear scanning.'],
    requires: ['target'], enterSeconds: .5, minimumReadSeconds: 1.6
  },

  // 4. Process & structure (5)
  {
    id: 'step-relay', category: 'process',
    tags: { medium: ['flow', 'screen'], energy: 'crisp', role: ['explain'] },
    name: ['步骤接力', 'Step relay'],
    purpose: ['轨迹连线带光点滑行交接，抵达瞬间下一节点临界阻尼弹性点亮。', 'Send a luminous pulse along the path so the next node lights with damped ease.'],
    objects: ['工作流、多步操作、机制链路', 'Workflows, multi-step procedures, pipelines'],
    trigger: ['口播进入下一步时连线滑行，抵达后点亮下站。', 'Send the pulse on the next spoken step and highlight arrival.'],
    reading: ['节点稳居原位，路径避开文字；示意流程需明确标注。', 'Keep nodes stable and label illustrative diagrams clearly.'],
    requires: ['target', 'nextTarget'], enterSeconds: .45, minimumReadSeconds: 1.1
  },
  {
    id: 'branch-return', category: 'process',
    tags: { medium: ['flow', 'screen'], energy: 'crisp', role: ['explain'] },
    name: ['分支与回退', 'Branch and return'],
    purpose: ['在决策点短暂停顿，随后沿真实分支或回退路径清晰走向目标。', 'Pause at the decision node, then trace the selected branch or retry path.'],
    objects: ['条件分支、审批放行/驳回、重试闭环', 'Decision branches, approvals, retry loops'],
    trigger: ['先停在判断点，再沿实际走向平滑延展路径。', 'Hold briefly at the branch point before tracing the path.'],
    reading: ['只高亮当前路径，其余分支保持柔和可读。', 'Highlight the active branch while keeping alternatives legible.'],
    requires: ['target', 'nextTarget'], enterSeconds: .5, minimumReadSeconds: 1.2
  },
  {
    id: 'object-relay', category: 'process',
    tags: { medium: ['flow'], energy: 'crisp', role: ['explain'] },
    name: ['对象接力', 'Object relay'],
    purpose: ['同一个需求、文件或任务卡片沿各站丝滑流转，持续交代状态演进。', 'Carry one persistent subject card smoothly across processing stations.'],
    objects: ['需求单、任务流、素材文件、交付链路', 'Requests, tasks, files, delivery chains'],
    trigger: ['按口播动作在站点间交接，抵达每站轻触留读。', 'Handoff between stations on spoken cues and settle to read.'],
    reading: ['对象身份前后一致，站点位置固定不动。', 'Keep object identity and station positions consistent.'],
    requires: ['relay', 'target', 'nextTarget'], enterSeconds: .7, minimumReadSeconds: 1.4
  },
  {
    id: 'category-map', category: 'process',
    tags: { medium: ['flow', 'text'], energy: 'calm', role: ['explain', 'closing'] },
    name: ['分类拓扑图', 'Category map'],
    purpose: ['从中心主题优雅展开分支连线，随口播逐一展开并点亮并列对象。', 'Fan clean branches from a central subject to reveal parallel categories.'],
    objects: ['工具生态、角色分工、功能矩阵', 'Tool ecosystems, team roles, feature groups'],
    trigger: ['讲到哪个对象就展开并轻亮点亮对应分支。', 'Reveal and emphasize each named entity on cue.'],
    reading: ['表达并列分类关系，不暗示未核验的统计占比。', 'Show qualitative grouping without implying invented proportions.'],
    requires: ['graphic:category'], enterSeconds: .4, minimumReadSeconds: 1.5
  },
  {
    id: 'checklist-tick', category: 'process',
    tags: { medium: ['text', 'flow'], energy: 'crisp', role: ['explain', 'closing'] },
    name: ['清单逐项勾选', 'Checklist tick'],
    purpose: ['要点条目依次落位，细线条对勾流畅划出，适合教程核对与复盘清单。', 'Reveal checklist rows in order and draw a crisp tick mark on each item.'],
    objects: ['操作步骤、避坑清单、验收要点', 'Tutorial checklists, takeaways, verification items'],
    trigger: ['每讲完一条平滑划出对勾并柔化已完成项。', 'Draw the checkmark as each point lands.'],
    reading: ['单屏 3–4 条为佳，文字精炼直观。', 'Keep to 3–4 concise rows per screen.'],
    requires: ['target'], enterSeconds: .38, minimumReadSeconds: 1.2
  },
  {
    id: 'deck-fan-overview', category: 'process',
    tags: { medium: ['flow', 'text'], energy: 'punchy', role: ['hook', 'explain'] },
    name: ['扇形发牌总览', 'Deck fan overview'],
    purpose: ['大数字锚定后卡片沿弧线依次展开，随后堆叠翻牌聚焦并丝滑归位成整齐网格。', 'Fan cards along an arc around a hero numeral, flip through each item, then settle into a clean grid.'],
    objects: ['Top N 盘点、工具合集、多能力开场总览', 'Top-N roundups, tool lists, multi-capability intros'],
    trigger: ['开场报总数时扇形发牌，逐项报名字时堆叠翻牌，收束时归位成网格。', 'Fan on the count hook, flip through items on cue, then settle into a grid.'],
    reading: ['适合 3–5 项合集开场，每张卡只留图标与 2–6 字短标题。', 'Best for 3–5 items with an icon and a short 2–6 word title per card.'],
    requires: ['target'], enterSeconds: .55, minimumReadSeconds: 1.6
  },
  {
    id: 'card-strip-sweep', category: 'process',
    tags: { medium: ['flow', 'text'], energy: 'crisp', role: ['explain', 'closing'] },
    name: ['三联编号进度卡', 'Numbered card strip'],
    purpose: ['三张等宽大编号色卡（01/02/03）配底部滑动进度胶囊，随口播丝滑巡检切换焦点。', 'Highlight three numbered cards (01/02/03) in sequence synced with a gliding bottom progress pill.'],
    objects: ['三步机制、核心三要素、无录屏抽象拆解', 'Three-step workflows, 3 core pillars, conceptual breakdowns'],
    trigger: ['口播依次讲到 01、02、03 时，底部进度滑块同步滑动并点亮当前卡片。', 'Slide the bottom indicator pill across 01, 02, and 03 as each point is spoken.'],
    reading: ['每张卡控制 4–8 字极简短语，一眼扫清结构。', 'Keep each card to a crisp short phrase for instant scanning.'],
    requires: ['target'], enterSeconds: .42, minimumReadSeconds: 1.4
  },

  // 5. Compare & state (5)
  {
    id: 'before-after', category: 'compare',
    tags: { medium: ['dual', 'screen', 'photo'], energy: 'crisp', role: ['proof', 'hook'] },
    name: ['同位拉幕对照', 'Aligned before / after'],
    purpose: ['阻尼滑块配极细光学分界刃，在同一构图里平滑揭开真实前后对比。', 'Glide a damped optical wipe across two aligned sources to reveal real change.'],
    objects: ['改版前后、修图前后、性能优化前后', 'Redesigns, edits, before/after results'],
    trigger: ['先留白识别前态，再平滑拉幕揭开真实后态。', 'Show the before state briefly, then wipe smoothly to the real after state.'],
    reading: ['两份证据严格同尺度对齐，绝不用模拟图冒充结果。', 'Match exact framing across both sources; never fake results.'],
    requires: ['comparison', 'target'], enterSeconds: .65, minimumReadSeconds: 1.5
  },
  {
    id: 'paired-compare', category: 'compare',
    tags: { medium: ['dual', 'screen'], energy: 'crisp', role: ['proof', 'explain'] },
    name: ['双栏同步对比', 'Paired comparison'],
    purpose: ['双证据并行保持相同尺度，讲到哪项差异就同步联动高亮两边对应区。', 'Hold two sources at equal scale and synchronously highlight matching regions.'],
    objects: ['两套方案、模型输出对照、产品对比', 'Alternatives, model outputs, product matchups'],
    trigger: ['讲到对比项时两边同步描边锁定差异点。', 'Synchronously highlight corresponding regions on spoken comparison.'],
    reading: ['竖屏优先上下等尺排列，保证文字细节清晰可读。', 'Stack evenly on vertical frames so details stay readable.'],
    requires: ['comparison', 'target', 'nextTarget'], enterSeconds: .35, minimumReadSeconds: 1.5
  },
  {
    id: 'state-change', category: 'compare',
    tags: { medium: ['screen'], energy: 'crisp', role: ['proof'] },
    name: ['原位状态变更', 'In-place state change'],
    purpose: ['极简扫描光带轻拂真实变化帧，让观众一眼认出同一区域的真实状态跃迁。', 'Pass a restrained optical sheen over the real transition frame and lock the new state.'],
    objects: ['审批通过、任务完成、开关切换、构建状态', 'Approvals, task completion, toggles, build states'],
    trigger: ['严格锚定在真实状态变化帧，绝不用动画伪造通过。', 'Anchor strictly to the observed transition frame; never fabricate success.'],
    reading: ['变化前留时间认出旧态，变化后稳健留读新态。', 'Allow time to read both the prior and updated state.'],
    requires: ['target', 'observed_state_change'], enterSeconds: .3, minimumReadSeconds: 1.2
  },
  {
    id: 'reveal-result', category: 'compare',
    tags: { medium: ['screen', 'photo'], energy: 'crisp', role: ['proof', 'closing'] },
    name: ['结果出现', 'Result reveal'],
    purpose: ['交付物出现瞬间柔和描边并推进底线收束，突出最终产出成果。', 'Trace the delivered artifact cleanly with a grounding bottom rule as it appears.'],
    objects: ['生成报告、代码 PR、成片预览、输出面板', 'Generated reports, PRs, previews, output panels'],
    trigger: ['交付物真实出现时顺滑描边并停稳。', 'Trace cleanly when the actual result becomes visible.'],
    reading: ['结果信息密集时自动延长留读时间。', 'Hold dense deliverables long enough for comfortable reading.'],
    requires: ['target', 'visible_result'], enterSeconds: .38, minimumReadSeconds: 1.5
  },
  {
    id: 'pros-cons-split', category: 'compare',
    tags: { medium: ['text', 'dual'], energy: 'crisp', role: ['explain', 'closing'] },
    name: ['优劣/正反矩阵', 'Pros & cons split'],
    purpose: ['中轴细线展开双侧观点栏，按口播节奏交替点亮正反两面或取舍维度。', 'Draw a crisp center axis and alternate focus between opposing trade-offs.'],
    objects: ['优缺点分析、买前必看、架构取舍', 'Pros/cons, trade-offs, verdict summaries'],
    trigger: ['讲到优势或短板时平滑点亮对应侧条目。', 'Illuminate each side cleanly as the narration weighs trade-offs.'],
    reading: ['每侧 2–3 条短句对齐排版，信息一眼扫清。', 'Balance 2–3 concise points per side for instant clarity.'],
    requires: ['target'], enterSeconds: .42, minimumReadSeconds: 1.5
  },

  // 6. Camera & transitions (4)
  {
    id: 'camera-handoff', category: 'camera',
    tags: { medium: ['flow', 'screen'], energy: 'calm', role: ['explain'] },
    name: ['镜头交接', 'Camera handoff'],
    purpose: ['镜头以平滑阻尼平移跟随交接对象抵达下一站，持续保留空间因果上下文。', 'Pan smoothly with a carried subject to preserve spatial and causal context.'],
    objects: ['同一画布中的多步流程、长界面演示', 'Multi-step flows on one canvas, wide UI tours'],
    trigger: ['对象出发时跟拍平移，到站后自然缓停。', 'Follow departure smoothly and settle without bounce.'],
    reading: ['以平稳平移为主，绝不循环缩放。', 'Use steady pans; never loop zooms.'],
    requires: ['relay', 'target', 'nextTarget'], enterSeconds: .7, minimumReadSeconds: 1.4
  },
  {
    id: 'depth-push', category: 'camera',
    tags: { medium: ['photo', 'screen'], energy: 'calm', role: ['hook', 'emphasis'] },
    name: ['景深微推', 'Subtle depth push'],
    purpose: ['极克制的电影级缓推（1.00 → 1.07）配轻微边缘收束，让静态画面拥有呼吸感。', 'Apply a restrained cinematic push-in (1.00 to 1.07) to breathe life into still visuals.'],
    objects: ['主视觉摄影、产品静物、人物特写、封面截图', 'Hero photography, product stills, portraits, key frames'],
    trigger: ['随整段口播匀速或柔缓推进，绝不突兀回弹。', 'Glide steadily across the beat without abrupt reversals.'],
    reading: ['幅度克制不裁切主体，保持画面高级沉稳。', 'Keep zoom subtle so framing stays composed and calm.'],
    requires: ['target'], enterSeconds: .6, minimumReadSeconds: 1.5
  },
  {
    id: 'pip-dock', category: 'camera',
    tags: { medium: ['dual', 'screen', 'photo'], energy: 'crisp', role: ['proof', 'explain'] },
    name: ['画中画切入', 'PiP dock'],
    purpose: ['辅助证据卡片从侧边临界阻尼弹性停靠，主画面同步轻微让位。', 'Dock a supporting evidence inset smoothly from the edge while the main view yields.'],
    objects: ['补充截图、参数浮窗、引用来源预览', 'Supporting captures, spec insets, source previews'],
    trigger: ['讲到补充佐证时顺滑切入停靠，讲完优雅收回。', 'Slide into dock on spoken proof and retract smoothly.'],
    reading: ['停靠区避开主画面核心主体与底部字幕带。', 'Dock clear of the focal subject and caption zone.'],
    requires: ['target'], enterSeconds: .42, minimumReadSeconds: 1.3
  },
  {
    id: 'wipe-transition', category: 'camera',
    tags: { medium: ['screen', 'photo', 'text'], energy: 'punchy', role: ['hook', 'explain'] },
    name: ['顺滑遮罩转场', 'Smooth wipe transition'],
    purpose: ['基于 `outExpo` 几何裁切的无痕章节切换，利落干净、零花哨特效。', 'Cut cleanly between chapters with an outExpo geometric mask wipe.'],
    objects: ['章节切换、场景转场、观点转折', 'Chapter cuts, scene changes, topic pivots'],
    trigger: ['在口播换段或转折瞬间干脆切过。', 'Trigger crisply at narrative chapter boundaries.'],
    reading: ['转场时长控制在 0.35–0.5s，不抢正文注意力。', 'Keep transitions brisk (0.35–0.5s) so content stays first.'],
    requires: ['target'], enterSeconds: .4, minimumReadSeconds: .8
  },
  {
    id: 'row-embed', category: 'process',
    tags: { medium: ['screen', 'data'], energy: 'crisp', role: ['explain', 'proof'] },
    name: ['列表磁吸镶嵌', 'Tactile row embed'],
    purpose: ['新条目从悬浮投影态“咔哒”磁吸压入列表平面，带 Z 轴纵深与底部暖光微闪。', 'Drop new rows from an elevated shadow state straight into the flat list plane with tactile snap.'],
    objects: ['任务列表、实验记录、更新日志、数据条目', 'Task tables, experiment logs, changelogs, data rows'],
    trigger: ['随口播逐条落槽，列表同步顺滑上推。', 'Snap each row into place on cue while the list scrolls smoothly.'],
    reading: ['保持单行精炼，落槽后恢复静止便于扫读。', 'Keep rows concise and rock-steady once seated.'],
    requires: ['target'], enterSeconds: .42, minimumReadSeconds: 1.2
  },
  {
    id: 'diagonal-sweep', category: 'compare',
    tags: { medium: ['dual', 'screen', 'photo'], energy: 'punchy', role: ['hook', 'proof'] },
    name: ['斜向光刃横扫', 'Diagonal sweep toggle'],
    purpose: ['从触发点发出一道斜角光刃横扫全屏，顺滑完成浅深模式或前后版本切换。', 'Sweep a crisp diagonal luminous blade across the frame to toggle modes or versions.'],
    objects: ['深浅模式切换、界面改版、风格前后对照', 'Theme toggles, UI overhauls, dramatic before/after'],
    trigger: ['在开关点击或观点转折瞬间斜向横扫全屏。', 'Sweep cleanly on the trigger click or turning point.'],
    reading: ['保持前后画面同构图对齐，让变化一目了然。', 'Keep both states spatially aligned so the contrast reads instantly.'],
    requires: ['comparison', 'target'], enterSeconds: .55, minimumReadSeconds: 1.4
  },
  {
    id: 'logo-flip-reveal', category: 'typography',
    tags: { medium: ['text', 'photo'], energy: 'crisp', role: ['hook', 'closing'] },
    name: ['图标 3D 翻转换标', '3D icon flip reveal'],
    purpose: ['图标沿 3D Y 轴翻转 180° 换标，随后向左滑开并柔焦展开品牌或章节标题。', 'Flip an icon 180° on the Y axis to reveal the mark, then glide open the title.'],
    objects: ['片头定版、片尾落款、产品/项目品牌亮相', 'Opening idents, closing sign-offs, product reveals'],
    trigger: ['用于片头亮相或片尾收束，干净利落。', 'Play at intro or outro beats with clean timing.'],
    reading: ['标志与短标题保持简洁，留足四周呼吸感。', 'Keep the mark and title minimal with generous breathing room.'],
    requires: ['target'], enterSeconds: .55, minimumReadSeconds: 1.3
  },
  {
    id: 'voice-prompt-send', category: 'typography',
    tags: { medium: ['text', 'screen'], energy: 'crisp', role: ['hook', 'explain'] },
    name: ['语音提示词发送', 'Voice prompt send'],
    purpose: ['底部声波胶囊实时跳动，上方逐词录入提示词，结束瞬间收拢为彩色气泡并确认发送。', 'Animate a live voice waveform while streaming words, then collapse into a sent prompt bubble.'],
    objects: ['AI 提示词演示、语音指令、对话开场钩子', 'AI prompts, voice commands, conversational hooks'],
    trigger: ['随口播逐词显现，句尾瞬间收拢发送并亮起确认对勾。', 'Stream words with speech, then morph into a sent bubble at the end.'],
    reading: ['控制在 1–2 行短句，最新词用主题强调色突出。', 'Keep to 1–2 short lines with the active word accented.'],
    requires: ['target'], enterSeconds: .5, minimumReadSeconds: 1.5
  },
  {
    id: 'blinds-slice-transition', category: 'camera',
    tags: { medium: ['text', 'photo', 'screen'], energy: 'punchy', role: ['hook', 'explain'] },
    name: ['3D 百叶窗切片转场', '3D blinds slice transition'],
    purpose: ['画面纵向切分为等宽 3D 竖条，从左到右错位翻转，带真实侧影完成撞色章节切换。', 'Slice the frame into vertical 3D strips that flip left-to-right with subtle shading into the next chapter.'],
    objects: ['大章节切换、强节奏开场、撞色主题转折', 'Major chapter breaks, high-energy hooks, bold pivots'],
    trigger: ['在章节大转折拍点触发，0.55 秒干脆翻过。', 'Trigger on major narrative beats with a crisp 0.55s flip.'],
    reading: ['用于大章节切换，避免在普通相邻镜头频繁滥用。', 'Reserve for major chapter turns rather than every cut.'],
    requires: ['target'], enterSeconds: .55, minimumReadSeconds: 1
  },
  {
    id: 'pain-stack-chaos', category: 'typography',
    tags: { medium: ['text', 'screen'], energy: 'punchy', role: ['hook'] },
    name: ['痛点卡片堆叠', 'Pain-point card stack'],
    purpose: ['微倾卡片密集错落弹出制造高频痛点压迫感，随后整体虚化退景、重锤弹出破局标题。', 'Stack tilted friction cards rapidly, then blur them back so one bold thesis title punches through.'],
    objects: ['产品宣传片开场痛点、高频卡点汇总', 'Launch-film opening frictions, pain-point montages'],
    trigger: ['前 3 秒随快节奏口播逐张弹堆，重音词瞬间虚化退景亮出主句。', 'Pop cards in sync with opening friction lines, then blur to reveal the punchline.'],
    reading: ['堆叠 3–5 张短标签即可，主标题出现后留足 1 秒定格。', 'Stack 3–5 short cards and hold the final thesis clearly for 1s.'],
    requires: ['target'], enterSeconds: .45, minimumReadSeconds: 1.2
  },
  {
    id: 'orbit-ring-bloom', category: 'process',
    tags: { medium: ['flow', 'photo'], energy: 'crisp', role: ['hook', 'explain'] },
    name: ['生态图标轨道绽放', 'Orbit ring bloom'],
    purpose: ['中心核心标志定锚，外围多个生态/平台/模型图标沿正圆轨道依次弹开环绕。', 'Anchor a central hub mark while ecosystem icons bloom outward along a clean circular orbit.'],
    objects: ['多平台支持、多模型生态、插件矩阵', 'Multi-platform support, model ecosystems, plugin hubs'],
    trigger: ['讲到生态广度或集成数量时由中心向圆环依次绽放。', 'Bloom outward from the center when introducing ecosystem breadth.'],
    reading: ['图标数量控制在 6–12 个视觉最干净，底部配一句简短汇总。', 'Keep 6–12 icons for crisp spacing with one short summary line below.'],
    requires: ['target'], enterSeconds: .55, minimumReadSeconds: 1.4
  },
  {
    id: 'drag-drop-handoff', category: 'process',
    tags: { medium: ['screen', 'flow'], energy: 'crisp', role: ['explain', 'proof'] },
    name: ['光标拖拽交接', 'Cursor drag-and-drop handoff'],
    purpose: ['模拟真实光标抓起会话/文件卡片平滑拖入目标输入区，松手弹出绿色完成确认胶囊。', 'Glide a cursor carrying a session or file card into a drop zone, settling into a confirmed handoff badge.'],
    objects: ['跨工具接力、上下文迁移、文件拖入工作流', 'Cross-agent handoff, context transfer, drag-and-drop workflows'],
    trigger: ['口播讲到“拖给/交给下一步”时开始平滑拖拽，落点瞬间亮起确认态。', 'Start the drag on the handoff phrase and flash confirmation on drop.'],
    reading: ['拖拽轨迹顺滑无抖动，落点确认胶囊清晰留读。', 'Keep the drag path smooth and hold the drop confirmation clearly.'],
    requires: ['target', 'nextTarget'], enterSeconds: .6, minimumReadSeconds: 1.3
  },
  {
    id: 'strikethrough-pivot', category: 'typography',
    tags: { medium: ['text'], energy: 'punchy', role: ['closing', 'hook'] },
    name: ['删除线反转金句', 'Strikethrough thesis pivot'],
    purpose: ['先呈现行业惯性观念，随即一笔横线干脆划掉，下方弹出撞色反转主张定调收尾。', 'Present the conventional wisdom, strike through it cleanly, and reveal the contrarian thesis underneath.'],
    objects: ['宣传片收尾口号、反常识观点、对比定调', 'Launch-film taglines, contrarian theses, punchy closings'],
    trigger: ['念完前半句瞬间迅速划出删除线，紧接着高亮弹出反转句。', 'Draw the strikethrough right after the setup phrase, then reveal the pivot line.'],
    reading: ['前后两句各不超过 10 字，对比反差越鲜明越有记忆点。', 'Keep both lines under 10 words for maximum contrast and recall.'],
    requires: ['target'], enterSeconds: .4, minimumReadSeconds: 1.5
  },
  {
    id: 'multi-waypoint-camera', category: 'camera',
    tags: { medium: ['screen'], energy: 'crisp', role: ['explain', 'proof'] },
    name: ['多点连续运镜', 'Multi-waypoint smooth camera'],
    purpose: ['同一张长界面内沿多个目标框做速度连续推拉平移，自动居中与防露白，彻底告别生硬跳切。', 'Glide smoothly across multiple target boxes on one capture with velocity-continuous framing and edge clamping.'],
    objects: ['多模块产品工作台、长截图导览、分步操作演示', 'Multi-panel SaaS studios, long captures, step-by-step UI tours'],
    trigger: ['同一画面讲到 2–3 个连续功能区时，按口播锚点依次停稳。', 'Anchor each camera waypoint to the spoken UI region and hold briefly for reading.'],
    reading: ['直接传归一化 target 矩形框，高亮标注锁死在内容层内，确保零裁切零漂移。', 'Pass normalized target boxes so auto-zoom and in-canvas brackets stay pixel-locked.'],
    requires: ['target'], enterSeconds: .55, minimumReadSeconds: 1.4
  },
  {
    id: 'flip-layout-morph', category: 'compare',
    tags: { medium: ['screen', 'flow'], energy: 'crisp', role: ['explain', 'emphasis'] },
    name: ['FLIP 布局平滑展开', 'FLIP layout morph'],
    purpose: ['概览网格中的重点卡片按帧驱动平滑放大展开为全宽聚焦主视窗，保持空间与身份连续。', 'Morph a highlighted overview card smoothly into a full-width focus stage using frame-driven FLIP transitions.'],
    objects: ['多方案概览切重点、卡片展开详情、前后结构对比', 'Overview-to-detail focus, feature deep dives, structural transitions'],
    trigger: ['从总览切入核心模块讲解时启动展开，其余卡片柔和退隐。', 'Expand when pivoting from overview to the hero point while sibling cards recede.'],
    reading: ['展开时长 0.55–0.7s，落稳后再切入内部细节变化。', 'Morph over 0.55–0.7s and settle before changing inner detail.'],
    requires: ['target'], enterSeconds: .6, minimumReadSeconds: 1.3
  },
  {
    id: 'shape-morph-evolution', category: 'process',
    tags: { medium: ['flow', 'data'], energy: 'crisp', role: ['explain', 'hook'] },
    name: ['同源矢量形变', 'Vector shape morph'],
    purpose: ['通过点对点 SVG 路径重采样实现几何形态与概念状态的流畅演化，让抽象升级一目了然。', 'Resample and morph SVG silhouettes point-to-point alongside concept transforms to visualize evolution cleanly.'],
    objects: ['架构升级、旧态到新态演进、抽象概念可视化', 'Architecture upgrades, state evolution, conceptual explainers'],
    trigger: ['口播讲到“从旧方案演化为新引擎”时同步触发几何与文本同源过渡。', 'Trigger on transformation phrases so geometry and copy evolve in lockstep.'],
    reading: ['保持主色与线宽跟随主题，避免同时叠加过多文字。', 'Keep fill and stroke bound to theme tokens with concise supporting copy.'],
    requires: ['target'], enterSeconds: .65, minimumReadSeconds: 1.3
  },
  {
    id: 'spatial-25d-stage', category: 'camera',
    tags: { medium: ['screen', 'photo'], energy: 'calm', role: ['hook', 'closing'] },
    name: ['2.5D 空间景深舞台', '2.5D spatial stage'],
    purpose: ['用声明式 CSS3D 透视倾角与多景深视差层为演示窗和主视觉赋予影棚级立体空间感。', 'Give product mockups and hero visuals subtle studio depth via declarative CSS3D tilt and parallax layers.'],
    objects: ['产品发布会开场、SaaS 演示窗、品牌收尾落版', 'Product launch hooks, SaaS showcase windows, brand closing cards'],
    trigger: ['开场或收尾主卡落位时以轻微透视角度缓推入稳，不眩晕。', 'Ease gently from subtle perspective tilt into a calm resting angle on hooks or closings.'],
    reading: ['倾角控制在 12° 以内，保证文字边缘锐利清晰、零 WebGL 负担。', 'Keep tilt under 12 degrees for crisp typography and fast CPU rendering.'],
    requires: ['target'], enterSeconds: .55, minimumReadSeconds: 1.4
  },
  {
    id: 'lottie-theme-accent', category: 'focus',
    tags: { medium: ['screen', 'text'], energy: 'punchy', role: ['emphasis', 'closing'] },
    name: ['主题联动 Lottie 微动效', 'Theme-synced Lottie accents'],
    purpose: ['帧同步播放 8 种内置 Bodymovin 矢量微动效（放射、雷达、勾选、星芒、进度环、轨道、箭头、声波），运行时自动继承主题配色。', 'Render 8 frame-synced Bodymovin vector accents (burst, beacon, check-seal, sparkle, ring, orbit, arrow, equalizer) recolored automatically to theme.json.'],
    objects: ['关键数字旁进度环、雷达定位点、验收勾选印章、开场星芒', 'Metric gauges, radar beacons, verification seals, opening sparkles'],
    trigger: ['挂在重音词或结论落点处点缀，每镜不超过 2 处以免喧宾夺主。', 'Trigger on emphasis words or conclusions; cap at two accents per scene.'],
    reading: ['严格按帧同步且自动换色，适配全平台 8 套主题。', 'Strictly frame-synced and auto-recolored across all 8 film themes.'],
    requires: ['target'], enterSeconds: .35, minimumReadSeconds: 1.0
  }
];

export const motionAssets: readonly MotionAsset[] = entries.map(entry => ({
  ...entry,
  family: entry.category,
  version: motionAssetVersion,
  sample: `/motion-samples/motion-lab-v2/${entry.id}-${motionAssetVersion}.mp4`
}));

export const motionTargetSchema = z.object({
  left: z.number().min(0).max(1),
  top: z.number().min(0).max(1),
  width: z.number().min(.02).max(1),
  height: z.number().min(.02).max(1)
}).strict().refine(box => box.left + box.width <= 1.000001 && box.top + box.height <= 1.000001, 'Target must fit inside the evidence.');

export const motionSelectionSchema = z.object({
  id: z.enum(motionAssetIds),
  version: z.literal(motionAssetVersion),
  nextTarget: motionTargetSchema.optional(),
  holdSeconds: z.number().min(.15).max(30).optional(),
  targetNode: z.number().int().min(0).max(5).optional(),
  nextNode: z.number().int().min(0).max(5).optional()
}).strict();

export const motionBeatSchema = z.object({
  asset: z.enum(motionAssetIds),
  version: z.literal(motionAssetVersion),
  at: z.number().nonnegative(),
  until: z.number().positive(),
  label: z.string().trim().min(1).max(54),
  target: motionTargetSchema,
  nextTarget: motionTargetSchema.optional(),
  space: z.enum(['media', 'world']).optional()
}).strict().refine(beat => beat.until > beat.at);

export type MotionBeat = z.infer<typeof motionBeatSchema>;
export type MotionSelection = z.infer<typeof motionSelectionSchema>;

export function motionDiagramTarget(index: number, count: number) {
  return { left: .14, top: .06 + index * .88 / count, width: .72, height: .6 / count };
}

export type MotionDiagramNode = { label: string; target: z.infer<typeof motionTargetSchema> };

export const motionStoryboardChoices = z.object({
  shots: z.array(z.object({
    shotId: z.string().min(1).max(100),
    reason: z.string().trim().min(1).max(240),
    mode: z.enum(['evidence', 'diagram', 'graphic']).optional(),
    nodes: z.array(z.string().trim().min(1).max(24)).min(2).max(4).optional(),
    graphic: motionGraphicChoiceSchema.optional(),
    cues: z.array(z.object({
      caption: z.number().int().nonnegative(),
      phrase: z.string().min(1).max(23).optional(),
      label: z.string().trim().min(1).max(54),
      target: motionTargetSchema.optional(),
      motion: motionSelectionSchema
    }).strict()).max(8).optional()
  }).strict().refine(shot => shot.mode === 'graphic' ? Boolean(shot.graphic) : shot.mode === 'diagram' ? Boolean(shot.cues?.length) : true,
    { message: 'Graphic mode requires graphic data; diagram mode requires anchored motion cues.' })).max(48),
  chains: z.array(motionChainChoiceSchema).max(8).optional(),
  omitted: z.array(z.object({ asset: z.string().trim().min(1).max(100), reason: z.string().trim().min(1).max(240) }).strict()).max(48).optional()
}).strict();

/** Writing guidance, not a quota. Timing is always derived from audio / real footage. */
export function motionPlanningGuide() {
  return {
    version: motionAssetVersion,
    rules: [
      'Choose an asset only when it helps explain this spoken action, consequence, process or comparison. Do not add motion to satisfy a count.',
      'Motions are strictly style-agnostic: output only semantic asset IDs, audio-anchored timing and spatial targets. Never hardcode colors, fonts, radii or fixed skins inside motion beats; the active film theme supplies the visual skin and damping feel.',
      'Anchor to actual voice timestamps and the observed action/state in evidence. Targets use normalized coordinates in the original media, not the surrounding frame. Set holdSeconds so emphasis ends before its target disappears or the source cuts away.',
      'Entry and reading seconds are starting guidance, not hard cut frequencies. Keep the evidence still enough to read. Never loop zooms to pass static-hold checks.',
      'A state-change requires observed before and after states in continuous footage. A result-reveal requires a visible result. Comparisons require two real aligned sources.',
      'Use nextTarget for process paths / paired comparisons. If evidence is missing, acquire it or use an explicitly labelled diagram. Never invent a product state.',
      'Keep a paired-compare scene in the paired layout for its whole duration. Do not mix it with single-source motions in the same scene. Comparison sources must have matching verified aspect ratios.',
      'Number and chart values must cite exact literal facts in the confirmed captions. Never invent statistics, timings, benchmarks or percentages. A category map is a labelled qualitative diagram. Skip line-chart if there is no real numeric series.',
      'Use object-relay and camera-handoff for a continuous narrative chain with one persistent subject. Station labels must come from the verified narration. Explain what happens at each station, not a montage of unrelated cards. Camera movement follows the subject and settles; no zoom loops.',
      'Preserve relationships: alternatives or parallel modes must not become a serial pipeline. An object relay is appropriate only when the same subject really continues through those steps. Use a category map or an explicit comparison for alternatives.'
    ],
    assets: motionAssets.map(asset => ({
      id: asset.id,
      version: asset.version,
      category: asset.category,
      family: asset.family ?? asset.category,
      tags: asset.tags,
      purpose: asset.purpose[0],
      objects: asset.objects[0],
      requires: asset.requires,
      trigger: asset.trigger[0],
      timing: { enterSeconds: asset.enterSeconds, minimumReadSeconds: asset.minimumReadSeconds },
      reading: asset.reading[0]
    }))
  };
}
