import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  copilotResultSchema, draftReviewErrors, inferVideoGenre, normalizeVideoDraftInput, projectVideoDraftSchema,
  projectVideoIntentSchema, reviewVideoDraft, spokenLength, videoDirectionSkill
} from '../dist/index.js';

const tourScript = [
  '看到一张喜欢的 AI 作品，却不知道该怎么把灵感变成自己的创作？OpenWeGo 惊喜的地方，是把“发现、学习、动手做”放进了一条更顺畅的路径里。',
  '比如你正在为咖啡店设计新品海报，可以先在发现页浏览品牌视觉、内容与封面、门店与小生意等分类，从精选作品中寻找适合的色彩、构图和氛围。',
  '进入创作配方，图片、运镜、风格和反推提示词被集中整理。',
  '有了想法，就能继续进入工具页。官网称，这里支持免注册免费生图，可输入提示词或上传最多三张参考图。',
  '这意味着，无论你是内容创作者、设计师，还是正在经营一家小店，都可以从寻找参考开始。',
  '需要说明的是，目前这些工具的生成速度、输出质量、使用限额以及图片处理准确度尚未实测。'
];

const promoBeats = [
  { role: 'hook', narration: '刷到一张好看的图，想做同款，却卡在第一句提示词？', visual: '手机滑过一张咖啡海报，停住' },
  { role: 'turn', narration: '打开 OpenWeGo，先找参考。', visual: '发现页点“门店与小生意”，网格刷新' },
  { role: 'proof', narration: '看中哪张，直接点开它背后的提示词。', visual: '点开作品，提示词面板滑出' },
  { role: 'proof', narration: '想让画面动起来？推镜头、跟拍、焦点转移，配方都拆好了。', visual: '三个运镜预览依次播放' },
  { role: 'payoff', narration: '换成你的主题，改几个词，就是你的作品。', visual: '把“拿铁”改成“桂花冷萃”' },
  { role: 'cta', narration: 'OpenWeGo，看到喜欢的，就能做出来。', visual: '品牌字标和网址' }
];
const direction = { genre: 'promo', audience: '给咖啡店做新品海报的店主', promise: '看到喜欢的，就能做出来', targetSeconds: 30, basis: '按每秒 4.2 字，约 126 字' };

test('bundled Skill matches the pinned hash', () => {
  const bytes = readFileSync(new URL('../../../skills/video-direction/SKILL.md', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), videoDirectionSkill.sha256);
});

test('spoken length counts Han characters and Latin words', () => {
  assert.equal(spokenLength('打开 OpenWeGo，先找参考。'), 8);
  assert.equal(spokenLength('3 个工具'), 5);
});

test('a website-tour script fails the promo checks', () => {
  const review = reviewVideoDraft({ narration: tourScript, visual: ['首页', '工具页'],
    direction: { ...direction, targetSeconds: 45 } });
  const codes = new Set(draftReviewErrors(review).map(issue => issue.code));
  for (const code of ['over_budget', 'reported_speech', 'disclaimer_in_narration', 'filler', 'tour_phrasing', 'hook_too_long']) {
    assert.ok(codes.has(code), `expected ${code}`);
  }
  assert.ok(review.issues.some(issue => issue.code === 'beats_missing'));
});

test('a paired promo script passes without errors', () => {
  const normalized = projectVideoDraftSchema.parse(normalizeVideoDraftInput({ title: 'OpenWeGo', direction, beats: promoBeats,
    notes: { unverified: ['生成速度和质量未实测'], claimsToConfirm: ['免注册免费生图'] },
    productionRoute: { kind: 'capture-motion', reason: '已有真实界面截图' } }));
  assert.deepEqual(normalized.narration, promoBeats.map(beat => beat.narration));
  assert.deepEqual(normalized.notes.materialGaps, []);
  const review = reviewVideoDraft(normalized);
  assert.deepEqual(draftReviewErrors(review), []);
  assert.ok(review.budget && review.spokenChars <= review.budget.max);
});

test('review genre may discuss untested items, promo may not', () => {
  const line = ['这次我们没测速度，尚未实测的部分先不下结论。', '结论：适合先试用。'];
  const asReview = reviewVideoDraft({ narration: line, visual: ['a', 'b'], direction: { ...direction, genre: 'review' } });
  const asPromo = reviewVideoDraft({ narration: line, visual: ['a', 'b'], direction });
  assert.ok(!asReview.issues.some(issue => issue.code === 'disclaimer_in_narration'));
  assert.ok(asPromo.issues.some(issue => issue.code === 'disclaimer_in_narration'));
});

test('legacy drafts and results still parse', () => {
  const legacy = { title: 'Widget', narration: ['团队如何审核？', 'Widget 将审批保留在工作区。'], visual: ['官方页面', '审批流程'] };
  assert.deepEqual(projectVideoDraftSchema.parse(legacy), legacy);
  assert.equal(normalizeVideoDraftInput(legacy), legacy);
  const review = reviewVideoDraft(legacy);
  assert.deepEqual(draftReviewErrors(review), []);
  assert.ok(copilotResultSchema.safeParse({ displayText: 'ok', model: 'm', videoDraft: legacy, draftReview: review }).success);
});

test('genre hints and the draft intent', () => {
  assert.equal(inferVideoGenre('帮我做一期 OpenWeGo 的宣传视频'), 'promo');
  assert.equal(inferVideoGenre('做个 OpenWeGo 上手教程'), 'tutorial');
  assert.equal(inferVideoGenre('实测一下这个工具好不好用'), 'review');
  assert.equal(inferVideoGenre('随便聊聊'), undefined);
  assert.ok(projectVideoIntentSchema.safeParse({ action: 'draft' }).success);
});

test('detects explicit no-voiceover requests', async () => {
  const { requestsSilentVideo } = await import('../dist/index.js');
  for (const text of ['不要配音，纯音乐加画面文字', '做一期无口播的视频', 'music only, no voiceover']) assert.equal(requestsSilentVideo(text), true, text);
  for (const text of ['帮我做一期宣传视频', '配音用男声', '口播要短一点']) assert.equal(requestsSilentVideo(text), false, text);
});

test('silent drafts are budgeted at reading pace', async () => {
  const { reviewVideoDraft } = await import('../dist/index.js');
  const lines = ['你要做新封面，却卡在视觉方向？', 'OpenWeGo，先找视觉参考。', '内容与封面、品牌视觉，按主题浏览。', '看中作品，继续查看完整提示词。', 'OpenWeGo，把灵感带到下一步。'];
  const draft = { narration: lines, visual: lines.map(() => '画面'), direction: { genre: 'promo', audience: '店主', promise: '找到做法', targetSeconds: 15, basis: '阅读' } };
  const silent = reviewVideoDraft({ ...draft, voiceMode: 'none' });
  assert.ok(!silent.issues.some(issue => issue.code === 'under_budget' || issue.code === 'over_budget'));
  assert.ok(silent.budget.max > reviewVideoDraft(draft).budget.max);
});

test('duration follows content when no target is set, and thin item cards fail', () => {
  const direction = { genre: 'roundup', audience: '开发者', promise: '挑一个用', basis: '2 条深讲，约 40 秒', takeaway: '按需要挑一个', throughline: 'frame', hookPayoff: [2, 3] };
  const narration = ['本周两个工具，一个审代码，一个批注方案。', '阿里开源的审码工具，叫 Open Code Review。提交前跑一下，问题直接评论到具体哪一行，在阿里内部用了两年。', '批注台 Plannotator 很短。'];
  const items = [
    { name: 'Open Code Review', identity: '审码工具', who: '开发者', moment: '提交前', outcome: '问题标到行', proof: '阿里内部两年', beats: [2] },
    { name: 'Plannotator', identity: '批注台', who: '开发者', moment: 'AI 交方案', outcome: '浏览器批注', beats: [3] }
  ];
  const review = reviewVideoDraft({ narration, visual: narration.map(() => '画面'), direction, items });
  assert.equal(review.budget, undefined);
  assert.ok(!review.issues.some(issue => issue.code === 'over_budget'));
  const codes = draftReviewErrors(review).map(issue => issue.code);
  assert.ok(codes.includes('item_proof_missing'));
  assert.ok(codes.includes('item_too_thin'));
  assert.ok(!review.issues.some(issue => issue.code === 'item_too_thin' && issue.message.includes('Open Code Review')));
});

test('sanitizeVideoDraftInput only fixes shape, restores skill identity from candidates and keeps content errors visible', async () => {
  const { sanitizeVideoDraftInput, projectVideoDraftSchema, normalizeVideoDraftInput } = await import('../dist/index.js');
  const candidate = { skillVersionId: 'builtin:maxsocial-motion@1.0.0', id: 'maxsocial-motion', commit: 'c'.repeat(40), entrySha256: 'a'.repeat(64) };
  const beats = [
    { role: 'hook', narration: '本周热榜前五，分成两路。', visual: '画面一', extra: 1 },
    { role: 'item', narration: '阿里开源的审码工具，叫 Open Code Review。提交前跑一下，问题直接标到具体哪一行，在阿里内部用了两年。', visual: '画面二' }
  ];
  const items = [{ name: 'Open Code Review', identity: '审码工具', who: '开发者', moment: '提交前', outcome: '问题标到行', proof: '阿里内部两年', beats: [2], note: 'x' }];
  const raw = {
    title: '热榜', foo: 1, beats, items,
    direction: { genre: 'roundup', audience: '开发者', promise: '挑一个用', basis: '2 条', targetSeconds: 'omit unless the user fixes a duration', takeaway: '' },
    creativeSkill: { skillVersionId: candidate.skillVersionId, id: 'maxsocial-motion', commit: 'd'.repeat(40), entrySha256: 'b'.repeat(64), reason: '沿用样式',
      style: { name: '产品手册', description: '说明书式版面', junk: true } },
    notes: { unverified: [], claimsToConfirm: [], materialGaps: [] }
  };
  assert.equal(projectVideoDraftSchema.safeParse(normalizeVideoDraftInput(raw)).success, false);
  const { value, dropped } = sanitizeVideoDraftInput(raw, [candidate]);
  const parsed = projectVideoDraftSchema.safeParse(normalizeVideoDraftInput(value));
  assert.ok(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues));
  assert.equal(parsed.data.creativeSkill.commit, candidate.commit);
  assert.equal(parsed.data.creativeSkill.entrySha256, candidate.entrySha256);
  assert.equal(parsed.data.direction.targetSeconds, undefined);
  for (const key of ['foo', 'beats.0.extra', 'items.0.note', 'creativeSkill.style.junk', 'direction.targetSeconds(non-numeric)', 'creativeSkill.commit(restored)', 'creativeSkill.entrySha256(restored)']) {
    assert.ok(dropped.includes(key), `expected ${key} in ${JSON.stringify(dropped)}`);
  }
  // No matching candidate: nothing is guessed, the wrong hash still fails validation.
  const unknown = sanitizeVideoDraftInput({ ...raw, creativeSkill: { ...raw.creativeSkill, skillVersionId: 'builtin:other@9' } }, [candidate]);
  assert.equal(unknown.value.creativeSkill.commit, 'd'.repeat(40));
  assert.ok(!unknown.dropped.some(entry => entry.includes('restored')));
  // Content problems are not hidden by sanitizing.
  const noProof = sanitizeVideoDraftInput({ ...raw, items: [{ ...items[0], proof: '' }] }, [candidate]);
  assert.equal(projectVideoDraftSchema.safeParse(normalizeVideoDraftInput(noProof.value)).success, false);
  const longTakeaway = sanitizeVideoDraftInput({ ...raw, direction: { ...raw.direction, takeaway: '热'.repeat(41) } }, [candidate]);
  assert.equal(projectVideoDraftSchema.safeParse(normalizeVideoDraftInput(longTakeaway.value)).success, false);
});

test('sparse and silent drafts are timed by shots, and explainer is its own genre', async () => {
  const { reviewVideoDraft, shotDwellSeconds, inferVideoGenre } = await import('../dist/index.js');
  const cards = ['你审代码只盯改动行？', '开源审码工具，通读全仓', '行级批注直指隐患', '阿里内部两年实战', '配好模型就开审'];
  const silent = reviewVideoDraft({ voiceMode: 'none', narration: cards, visual: cards.map(() => '画面'),
    direction: { genre: 'promo', audience: '开发者', promise: '读懂全仓再审', basis: '5 镜', targetSeconds: 30, narrationDensity: 'none' } });
  assert.equal(silent.estimatedSeconds, cards.length * shotDwellSeconds);
  assert.ok(!silent.issues.some(issue => issue.code === 'under_budget'));
  const three = reviewVideoDraft({ voiceMode: 'none', narration: cards.slice(0, 3), visual: ['a', 'b', 'c'],
    direction: { genre: 'promo', audience: '开发者', promise: '读懂全仓再审', basis: '3 镜', targetSeconds: 30, narrationDensity: 'none' } });
  assert.ok(three.issues.some(issue => issue.code === 'under_budget' && issue.message.includes('镜头')));
  assert.equal(inferVideoGenre('做一期财经复盘：2022 年美联储加息的影响'), 'explainer');
});

test('explainer numbers without sources are flagged, not blocked', async () => {
  const { reviewVideoDraft, draftReviewErrors } = await import('../dist/index.js');
  const lines = ['2022 年纳指跌 33%，为什么比大盘多跌？', '答案是加息压低了估值倍数。'];
  const draft = { narration: lines, visual: ['a', 'b'], direction: { genre: 'explainer', audience: '投资人', promise: '看懂加息', basis: '2 句' } };
  const unsourced = reviewVideoDraft(draft, { sourced: false });
  assert.ok(unsourced.issues.some(issue => issue.code === 'unsourced_numbers' && issue.severity === 'warning'));
  assert.ok(!draftReviewErrors(unsourced).some(issue => issue.code === 'unsourced_numbers'));
  assert.ok(!reviewVideoDraft(draft, { sourced: true }).issues.some(issue => issue.code === 'unsourced_numbers'));
});

test('opinion genre, presentationMode inference, and starter opinion templates', async () => {
  const {
    inferVideoGenre,
    inferPresentationMode,
    reviewVideoDraft,
    draftReviewErrors,
    starterCreationTemplates
  } = await import('../dist/index.js');
  assert.equal(inferVideoGenre('我想做一条反常识的口播观点短视频'), 'opinion');
  assert.equal(inferPresentationMode('用数字人出镜配 TTS 讲这个观点'), 'avatar-tts');
  assert.equal(inferPresentationMode('我自己真人出镜口播拍一条'), 'human-on-camera');
  assert.equal(inferPresentationMode('无人出镜纯动效加配音'), 'faceless-tts');

  const opinionDraft = {
    narration: ['很多人做短视频不火，错在自嗨。', '把自我介绍全删掉，第一句直接抛结论。'],
    visual: ['大字反差卡', '对比卡'],
    beats: [
      { role: 'hook', narration: '很多人做短视频不火，错在自嗨。', visual: '大字反差卡', visualSlot: 'speaker_primary' },
      { role: 'claim', narration: '把自我介绍全删掉，第一句直接抛结论。', visual: '对比卡', visualSlot: 'visual_insert' }
    ],
    direction: {
      genre: 'opinion',
      audience: '短视频创作者',
      promise: '3 秒留住观众',
      basis: '2 拍测试',
      takeaway: '前三秒直接抛反差结论',
      throughline: 'thesis',
      hookPayoff: [2],
      presentationMode: 'avatar-tts'
    }
  };
  const review = reviewVideoDraft(opinionDraft, { sourced: false });
  assert.deepEqual(draftReviewErrors(review), []);

  const opinionSlugs = starterCreationTemplates.filter(t => t.slug.startsWith('opinion-')).map(t => t.slug);
  assert.deepEqual(opinionSlugs.sort(), ['opinion-avatar-tts', 'opinion-faceless-tts', 'opinion-human-talking-head']);
});

test('item_name_unspoken ignores parenthetical suffixes and matches case-insensitively', () => {
  const direction = { genre: 'roundup', audience: '开发者', promise: '挑一个用', basis: '2 条深讲，约 40 秒', takeaway: '按需要挑一个', throughline: 'frame', hookPayoff: [2, 3] };
  const narration = [
    '本周两个实用仓库，按你手头的活挑。',
    '做网页看第三名。网页开发技能 Modern Web Guidance，能给编程助手查现代写法，再看哪些浏览器能用。',
    '另一个工具能帮你自动整理会议纪要和客户近况，发消息前会先问你确认。'
  ];
  const items = [
    { name: 'Modern Web Guidance (Source)', identity: '网页开发技能', who: '前端开发者', moment: '写现代交互', outcome: '查现代写法和兼容性', proof: '官方 README 弹窗动画检索示例', beats: [2] },
    { name: 'Nod (Preview)', identity: '个人助理', who: '开会前的人', moment: '翻旧消息', outcome: '生成会前简报', proof: '官方 README 展示一页简报', beats: [3] }
  ];
  const review = reviewVideoDraft({ narration, visual: narration.map(() => '画面'), direction, items });
  assert.ok(!review.issues.some(issue => issue.code === 'item_name_unspoken' && issue.message.includes('Modern Web Guidance (Source)')));
  assert.ok(review.issues.some(issue => issue.code === 'item_name_unspoken' && issue.message.includes('Nod (Preview)')));
});
