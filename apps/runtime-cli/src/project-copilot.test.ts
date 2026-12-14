import assert from 'node:assert/strict';

import { executeProjectCopilot, needsProjectMaterialReview, parseCopilotJson } from './project-copilot.js';
import { extractBackgroundQuery } from './project-research.js';
import { githubResearchTargets, readRemotionTemplate, remotionDraftTemplateCandidates, remotionNarration, requestedReferenceTemplate, requestsProjectVideoReview } from '@maxsocial/shared';
import { buildRemotionEpisode } from './video-timeline.js';
import { applyEditorialRepairs } from './video-editorial-repair.js';

const originalModel = process.env.MAXSOCIAL_COPILOT_MODEL;
const originalPort = process.env.MAXSOCIAL_COPILOT_PORT;

process.env.MAXSOCIAL_COPILOT_MODEL = 'test-model';
process.env.MAXSOCIAL_COPILOT_PORT = '18081';

const originalFetch = globalThis.fetch;
assert.equal(needsProjectMaterialReview([{versionId:'new',sha256:'a'}],[]),true);
assert.equal(needsProjectMaterialReview([{versionId:'same',sha256:'a'}],[{versionId:'same',sha256:'a'}]),false);
assert.equal(needsProjectMaterialReview([{versionId:'same',sha256:'b'}],[{versionId:'same',sha256:'a'}]),true);
globalThis.fetch = async () => new Response(JSON.stringify({
  choices: [{ message: { content: '```json\n{"reply":"先确认受众。","guidance":{"phase":"clarifying","clarifications":[{"id":"audience","statement":"核心受众是短视频创作者"}]}}\n```' } }]
}), { status: 200, headers: { 'content-type': 'application/json' } });

try {
  const progress: unknown[] = [];
  const result = await executeProjectCopilot({
    id: 'task_1', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
    input: { context: { history: [], brief: {} }, prompt: '分析产品' }
  }, { onEvent: async (event) => { progress.push(event.metadata?.status); } });
  assert.deepEqual(progress, ['running', 'completed']);
  assert.equal(result.result.displayText, '先确认受众。');
  assert.equal(result.result.model, 'test-model');
  assert.deepEqual(result.result.guidance, {
    phase: 'clarifying',
    clarifications: [{ id: 'audience', statement: '核心受众是短视频创作者' }]
  });
  const largeInventory=Array.from({length:30},(_,index)=>({versionId:'image-'+index,name:'image',kind:'reference',
    description:'d'.repeat(600),limitation:'l'.repeat(400),suggestedUse:'u'.repeat(400)}));
  globalThis.fetch=async()=>Response.json({choices:[{message:{content:JSON.stringify({reply:'Inventory ready',materialInventory:largeInventory})}}]});
  const inventoryResult=await executeProjectCopilot({id:'large_inventory',workspaceId:'workspace_1',kind:'project_copilot',status:'running',
    input:{context:{history:[],brief:{}},prompt:'Inspect the material library'}},{});
  assert.equal((inventoryResult.result.materialInventory as unknown[]).length,30);
  assert.equal(inventoryResult.result.displayText,'Inventory ready');

  const url = 'https://github.com/example/widget/blob/main/README.zh-CN.md';
  const prompts = ['用「截图动效」重做 Widget，做到成片待审，不用发布。', url];
  assert.equal(requestsProjectVideoReview(prompts[0]), true);
  assert.equal(requestsProjectVideoReview('先分析，暂不制作成片待审'), false);
  assert.equal(requestedReferenceTemplate(prompts[0])?.id, 'product-capture-promo');
  assert.equal(requestedReferenceTemplate('不用「截图动效」'), undefined);
  assert.equal(githubResearchTargets(prompts)[0]?.url, url);
  assert.equal(githubResearchTargets(['https://github.com/other/widget/blob/main/.env', 'https://github.com.evil.test/org/repo']).length, 0);

  const attempts: string[] = [];
  let analysisAttempts = 0;
  globalThis.fetch = async (input, init) => {
    const address = new URL(String(input));
    attempts.push(address.hostname);
    if (address.hostname === 'raw.githubusercontent.com') return new Response(null, { status: 404 });
    if (address.hostname === 'api.github.com') {
      return new Response('Widget brings several team review steps into a shared workspace, with separate human approvals.');
    }
    const body = JSON.parse(String(init?.body));
    assert.match(body.messages.at(-1).content, /"verifiedOfficialSources":\[\{/);
    const response = ++analysisAttempts === 1 ? { reply: '请贴 README。' }
      : { reply: '已准备口播和视觉方案。', videoDraft: { title: 'Widget 的团队审核', narration: ['团队如何审核？', 'Widget 将审批保留在工作区。'], visual: ['官方页面', '审批流程'] } };
    return Response.json({ choices: [{ message: { content: JSON.stringify(response) } }] });
  };
  const drafted = await executeProjectCopilot({ id: 'task_2', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
    input: { context: { history: [], brief: {} }, prompt: prompts[0], projectVideoResearch: { urls: [url] } } }, {});
  assert.deepEqual(attempts, ['raw.githubusercontent.com', 'api.github.com', '127.0.0.1', '127.0.0.1']);
  assert.equal((drafted.result.research as { sources: unknown[] }).sources.length, 1);
  assert.equal((drafted.result.videoDraft as { title: string }).title, 'Widget 的团队审核');

  const candidate = remotionDraftTemplateCandidates[0]!;
  const draft = { title: 'Widget 团队审核', narration: ['审核怎么做？', '在工作台确认结果。'],
    visual: ['展示工作台', '突出确认状态'], template: { id: candidate.id, version: candidate.version, reason: '适合演示审核过程。' } };
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const address = new URL(String(input));
    calls.push(address.pathname);
    if (address.pathname === '/search/repositories') {
      assert.match(address.searchParams.get('q')!, /Widget in:name/);
      return Response.json({ items: [{ html_url: 'https://github.com/example/Widget', default_branch: 'main', owner: { login: 'example' } }] });
    }
    if (address.hostname === 'raw.githubusercontent.com') return new Response('Widget is the public project workspace for reviewing changes and confirming results.');
    const messages = JSON.parse(String(init?.body)).messages;
    const prompt = messages.at(-1).content;
    const response = messages[0].content.includes('videoIntent')
      ? prompt.includes('这个版本的样式') ? { reply: '说明样式。' }
        : { reply: '正在推进。', videoIntent: prompt.includes('审批换成真实操作')
          ? { action: 'revise_visual' } : prompt.includes('开头再短些')
          ? { action: 'revise' } : { action: 'discover', subject: 'example Widget' } }
      : { reply: '已起草。', videoDraft: draft };
    return Response.json({ choices: [{ message: { content: JSON.stringify(response) } }] });
  };
  const namedRequest = { urls: [], inferIntent: true, chinese: true, templates: [candidate] };
  const work = (prompt: string, context: Record<string, unknown> = {}) => executeProjectCopilot({
    id: 'task_intent', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
    input: { prompt, context: { history: [], brief: {}, ...context }, projectVideoResearch: namedRequest }
  }, {});
  const autoDraft = await work('我想拍个短片，给大家讲讲 Widget 怎么用。');
  const routedDraft = { ...draft, productionRoute: { kind: 'template', reason: draft.template.reason } };
  assert.deepEqual(autoDraft.result.videoDraft, routedDraft);
  assert.match(JSON.stringify(autoDraft.result.research), /github.com\/example\/Widget/);
  assert.deepEqual(calls.splice(0), ['/v1/chat/completions', '/search/repositories', '/example/Widget/main/README.zh-CN.md', '/v1/chat/completions']);
  const editContext = { currentVideoDraft: draft, currentVideoResearch: autoDraft.result.research };
  assert.deepEqual((await work('开头再短些。', editContext)).result.videoDraft, routedDraft);
  assert.deepEqual(calls.splice(0), ['/v1/chat/completions', '/v1/chat/completions']);
  assert.equal((await work('这个版本的样式有什么特点？', editContext)).result.displayText, '说明样式。');
  assert.deepEqual(calls, ['/v1/chat/completions']);
  calls.length = 0;
  const visualChange = await work('审批换成真实操作和结果。', { ...editContext, currentVideoProduction: { taskId: 'render-approved' } });
  assert.deepEqual(visualChange.result.visualRevision, { sourceTaskId: 'render-approved' });
  assert.equal(visualChange.result.videoDraft, undefined);
  assert.deepEqual(calls, ['/v1/chat/completions']);
  const installed={id:'lemo-opuscar',skillVersionId:'installed_v1',commit:'a'.repeat(40),entrySha256:'b'.repeat(64),name:'Lemo',description:'风格化视频',adapter:'lemo',capabilities:[],styles:[{id:'paper',name:'Paper'}],source:{repository:'example/lemo',id:'lemo-opuscar',commit:'a'.repeat(40)}};
  let first=true;
  globalThis.fetch=async(_input,init)=>{
    const messages=JSON.parse(String(init?.body)).messages;
    const payload=messages.at(-1).content;
    if(first){first=false;assert.match(payload,/availableCreativeSkills/);assert.match(payload,/installed_v1/);
      return Response.json({choices:[{message:{content:JSON.stringify({reply:'重新选样式。',videoIntent:{action:'revise',scope:'style'}})}}]});}
    assert.match(payload,/creativeSkillCandidates/);
    return Response.json({choices:[{message:{content:JSON.stringify({reply:'口播保留，样式已推荐。',videoDraft:{...draft,narration:['不应接受的文字改写。','原稿应该保留。'],creativeSkill:{id:installed.id,skillVersionId:installed.skillVersionId,commit:installed.commit,entrySha256:installed.entrySha256,reason:'适合真实产品界面导览。',style:{name:'Paper',description:'纸上图像导览',referenceAssetId:'paper'}}}})}}]});
  };
  const selected=await executeProjectCopilot({id:'style_selection',workspaceId:'workspace_1',kind:'project_copilot',status:'running',input:{prompt:'沿用中文稿，用已安装的视频 Skill 重新推荐样式，先确认，不制作。',context:{history:[],brief:{},...editContext},projectVideoResearch:{urls:[],inferIntent:true,chinese:true,creativeSkills:[installed]}}},{});
  assert.equal((selected.result.videoDraft as {creativeSkill:{skillVersionId:string}}).creativeSkill.skillVersionId,installed.skillVersionId);
  assert.deepEqual((selected.result.videoDraft as {narration:string[]}).narration,draft.narration);
  first=true;
  const approved=selected.result.videoDraft as Record<string,unknown>;
  globalThis.fetch=async()=>Response.json({choices:[{message:{content:JSON.stringify(first
    ? (first=false,{reply:'修改口播。',videoIntent:{action:'revise',scope:'narration'}})
    : {reply:'已按新素材更新。',videoDraft:{...approved,narration:['根据用户图片更新的口播。','保持原来确认的样式。'],
      creativeSkill:{...(approved.creativeSkill as Record<string,unknown>),style:{name:'Unrequested style',description:'不应改变的视觉风格'}}}})}}]});
  const revised=await executeProjectCopilot({id:'narration_selection',workspaceId:'workspace_1',kind:'project_copilot',status:'running',
    input:{prompt:'按项目素材更新口播，风格保留。',context:{history:[],brief:{},...editContext,currentVideoDraft:approved},
      projectVideoResearch:{urls:[],inferIntent:true,chinese:true,creativeSkills:[installed]}}},{});
  assert.deepEqual((revised.result.videoDraft as Record<string,unknown>).creativeSkill,approved.creativeSkill);
  assert.deepEqual((revised.result.videoDraft as {narration:string[]}).narration,['根据用户图片更新的口播。','保持原来确认的样式。']);

  // A rough idea without sources still produces a directed draft; failed script checks trigger one rewrite.
  const direction = { genre: 'promo', audience: '给咖啡店做新品海报的店主', promise: '看到喜欢的，就能做出来', targetSeconds: 20, basis: '按每秒 4.2 字，约 84 字' };
  const tourBeats = [
    { role: 'hook', narration: '官网称，这个工具把发现、学习和动手做放进了一条更顺畅的路径里，适合每一个想创作的人。', visual: '首页' },
    { role: 'cta', narration: '需要说明的是，生成速度尚未实测。', visual: '品牌' }
  ];
  const goodBeats = [
    { role: 'hook', narration: '想做同款海报，却卡在第一句提示词？', visual: '空白输入框光标闪烁' },
    { role: 'proof', narration: '看中哪张，直接点开它背后的提示词。', visual: '提示词面板滑出' },
    { role: 'cta', narration: '看到喜欢的，就能做出来。', visual: '品牌字标' }
  ];
  const polishedBeats = goodBeats.map((beat, index) => index === 1 ? { ...beat, narration: '看中哪张，点开就能照着它的提示词做。' } : beat);
  const ideaContracts: string[] = [];
  let ideaCall = 0;
  let criticCalls = 0;
  globalThis.fetch = async (_input, init) => {
    const messages = JSON.parse(String(init?.body)).messages;
    if (String(messages[0].content).includes('script critic')) {
      criticCalls += 1;
      const notes = criticCalls === 1 ? ['开场有转述腔和免责句，请直接对观众说话。'] : criticCalls === 2 ? ['第二段补一句能拿它做什么。'] : [];
      const mark = criticCalls === 1 ? 2 : criticCalls === 3 ? 5 : 3;
      return Response.json({ choices: [{ message: { content: JSON.stringify({ reply: 'ok', scriptQa: { restatement: '看到喜欢的就能做出来', hookPaid: true,
        scores: { information: mark, clarity: mark, rhythm: mark, listenability: mark, ending: mark }, issues: notes } }) } }] });
    }
    ideaContracts.push(messages[0].content);
    const response = ++ideaCall === 1 ? { reply: '开始起草。', videoIntent: { action: 'draft' } }
      : ideaCall === 2 ? { reply: '初稿。', videoDraft: { title: '海报灵感', direction, beats: tourBeats, notes: { unverified: [] } } }
      : ideaCall === 3 ? { reply: '已重写。', videoDraft: { title: '海报灵感', direction, beats: goodBeats, notes: { unverified: ['生成速度未实测'] } } }
      : { reply: '已润色。', videoDraft: { title: '海报灵感', direction, beats: polishedBeats, notes: { unverified: ['生成速度未实测'] } } };
    return Response.json({ choices: [{ message: { content: JSON.stringify(response) } }] });
  };
  const ideaEvents: unknown[] = [];
  const idea = await executeProjectCopilot({ id: 'idea_draft', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
    input: { prompt: '帮我做一期海报工具的宣传视频，先出脚本。', context: { history: [], brief: {} }, projectVideoResearch: { urls: [], inferIntent: true, chinese: true } } },
    { onEvent: async event => { ideaEvents.push(event.metadata?.kind); } });
  // Round 1 tourBeats is caught deterministically (saving an LLM critic call), Round 2 goodBeats gets criticCalls===1 (score 2 -> rewrite),
  // Round 3 gets criticCalls===2 (score 3 -> polish round), Round 4 upgrades to 5/5.
  assert.equal(ideaCall, 5);
  assert.match(ideaContracts[1]!, /Spoken-first, preserve raw human edge/);
  assert.match(ideaContracts[1]!, /--- Video Direction Skill ---/);
  assert.match(ideaContracts[1]!, /User revision priority:/);
  assert.match(ideaContracts[1]!, /productionRoute\.missing/);
  assert.match(ideaContracts[2]!, /Script checks failed/);
  assert.match(ideaContracts[2]!, /without mentioning internal draft rewrites/);
  const ideaDraft = idea.result.videoDraft as { narration: string[]; beats: unknown[]; productionRoute: { kind: string; missing?: string } };
  assert.deepEqual(ideaDraft.narration, polishedBeats.map(beat => beat.narration));
  assert.equal(ideaDraft.productionRoute.kind, 'text-motion');
  assert.ok(ideaDraft.productionRoute.missing);
  assert.deepEqual((idea.result.draftReview as { issues: Array<{ severity: string }> }).issues.filter(issue => issue.severity === 'error'), []);
  assert.deepEqual((idea.result.research as { sources: unknown[] }).sources, []);
  assert.ok(ideaEvents.includes('video_direction') && ideaEvents.includes('draft_review'));
  assert.equal(criticCalls, 3);
  const ideaReview = idea.result.draftReview as { critic?: { status: string }; rounds?: number; blocked?: boolean; polished?: boolean };
  assert.equal(ideaReview.polished, true);
  assert.equal(ideaReview.critic?.status, 'passed');
  assert.equal(ideaReview.rounds, 2);
  assert.equal(ideaReview.blocked, false);

  // When no rewrite happened (rounds === 0) and a passed draft has a borderline score (< 4) with critic notes, polish runs once.
  {
    const polishContracts: string[] = [];
    let polishCall = 0;
    let polishCriticCalls = 0;
    globalThis.fetch = async (_input, init) => {
      const messages = JSON.parse(String(init?.body)).messages;
      if (String(messages[0].content).includes('script critic')) {
        polishCriticCalls += 1;
        const notes = polishCriticCalls === 1 ? ['第二段补一句能拿它做什么。'] : [];
        const mark = polishCriticCalls === 2 ? 5 : 3;
        return Response.json({ choices: [{ message: { content: JSON.stringify({ reply: 'ok', scriptQa: { restatement: '看到喜欢的就能做出来', hookPaid: true,
          scores: { information: mark, clarity: mark, rhythm: mark, listenability: mark, ending: mark }, issues: notes } }) } }] });
      }
      polishContracts.push(messages[0].content);
      const response = ++polishCall === 1 ? { reply: '开始起草。', videoIntent: { action: 'draft' } }
        : polishCall === 2 ? { reply: '初稿。', videoDraft: { title: '海报灵感', direction, beats: goodBeats, notes: { unverified: ['生成速度未实测'] } } }
        : { reply: '已润色。', videoDraft: { title: '海报灵感', direction, beats: polishedBeats, notes: { unverified: ['生成速度未实测'] } } };
      return Response.json({ choices: [{ message: { content: JSON.stringify(response) } }] });
    };
    const polished = await executeProjectCopilot({ id: 'idea_polish', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
      input: { prompt: '帮我做一期海报工具的宣传视频，先出脚本。', context: { history: [], brief: {} }, projectVideoResearch: { urls: [], inferIntent: true, chinese: true } } }, {});
    assert.equal(polishCall, 3);
    assert.equal(polishCriticCalls, 2);
    assert.match(polishContracts[2]!, /Polish it using these reviewer notes/);
    const polishedDraft = polished.result.videoDraft as { narration: string[] };
    assert.deepEqual(polishedDraft.narration, polishedBeats.map(beat => beat.narration));
    const polishedReview = polished.result.draftReview as { rounds?: number; polished?: boolean };
    assert.equal(polishedReview.rounds, 0);
    assert.equal(polishedReview.polished, true);
  }

  // First-turn confirmation gate in brief.constraints (e.g. GitHub Trending Markdown table) must pause in clarifying before writing videoDraft.
  {
    const gatePrompts: string[] = [];
    globalThis.fetch = async (input, init) => {
      const address = new URL(String(input));
      if (address.hostname === 'raw.githubusercontent.com') return new Response('# Plannotator\nBrowser review surface for coding agents.');
      const messages = JSON.parse(String(init?.body)).messages;
      gatePrompts.push(String(messages[0].content) + '\n' + String(messages.at(-1).content));
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        reply: '| 排名 | 仓库名 | 一句话定位 | 核心亮点 | 星标 |\n| --- | --- | --- | --- | --- |\n| 1 | backnotprop/plannotator | 浏览器方案批注台 | 圈选原文回传助手 | 1200 |',
        guidance: { phase: 'clarifying', clarifications: [{ id: 'confirm_list', statement: '确认按以上入选仓库进入口播与分镜成片方案。' }] }
      }) } }] });
    };
    const gated = await executeProjectCopilot({ id: 'github_gate_turn1', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
      input: {
        prompt: '制作一期 github trending 热榜的短视频',
        context: {
          history: [],
          brief: { constraints: ['模板规则：第一轮先用 Markdown 表格列出本次入选的 5 个 GitHub 仓库（排名、仓库名、一句话定位、核心亮点与星标），确认后再进入成片方案。'] },
          sources: [{ title: 'backnotprop/plannotator', url: 'https://github.com/backnotprop/plannotator', rank: 1, totalStars: 1200, starsPeriod: 350, capturedAt: '2026-12-03T08:15:00.000Z', chartUrl: 'https://github.com/trending?since=weekly' }]
        },
        projectVideoResearch: { urls: ['https://github.com/backnotprop/plannotator'], inferIntent: true, chinese: true }
      } }, {});
    assert.equal(gatePrompts.length, 1);
    assert.match(gatePrompts[0]!, /Follow the first-turn confirmation rule/);
    assert.equal(gated.result.videoDraft, undefined);
    assert.equal((gated.result.guidance as { phase?: string } | undefined)?.phase, 'clarifying');
    assert.match(String(gated.result.displayText), /backnotprop\/plannotator/);
    assert.equal(((gated.result.research as { sources?: unknown[] } | undefined)?.sources ?? []).length, 1);
  }

  // Shape mistakes (copied placeholder, unknown keys, miscopied Skill hashes) are repaired before validation,
  // so a usable draft does not need a retry. Content is still checked by the schema and the script review.
  {
    const sanitizeBeats = [
      { role: 'hook', narration: '想做同款海报，你却卡在第一句提示词？', visual: '空白输入框光标闪烁', extra: 'x' },
      { role: 'proof', narration: '看中哪张，直接点开它背后的提示词。', visual: '提示词面板滑出' },
      { role: 'cta', narration: '看到喜欢的，就能做出来。', visual: '品牌字标' }
    ];
    const sanitizeDirection = { genre: 'promo', audience: '给咖啡店做新品海报的店主', promise: '看到喜欢的，就能做出来', basis: '3 句短稿，按内容估时',
      targetSeconds: 'omit unless the user or template fixes a duration', takeaway: '看到喜欢的，就能做出来', throughline: 'frame', hookPayoff: [2, 3] };
    const sanitizeSkill = { skillVersionId: installed.skillVersionId, id: installed.id, commit: 'f'.repeat(40), entrySha256: 'e'.repeat(64),
      reason: '沿用已安装的样式', style: { name: 'Paper', description: '纸面风格', junk: true } };
    let writingCalls = 0, criticCalls2 = 0, step = 0;
    globalThis.fetch = async (_input, init) => {
      const system = String(JSON.parse(String(init?.body)).messages[0].content);
      if (system.includes('script critic')) {
        criticCalls2 += 1;
        return Response.json({ choices: [{ message: { content: JSON.stringify({ reply: 'ok', scriptQa: { restatement: '看到喜欢的就能做出来', hookPaid: true,
          scores: { information: 4, clarity: 4, rhythm: 4, listenability: 4, ending: 4 }, issues: [] } }) } }] });
      }
      const response = ++step === 1 ? { reply: '开始起草。', videoIntent: { action: 'draft' } }
        : (writingCalls += 1, { reply: '初稿。', foo: 1, videoDraft: { title: '海报灵感', direction: sanitizeDirection, beats: sanitizeBeats,
          creativeSkill: sanitizeSkill, notes: { unverified: [], claimsToConfirm: [], materialGaps: [] }, stray: true } });
      return Response.json({ choices: [{ message: { content: JSON.stringify(response) } }] });
    };
    const sanitizeEvents: unknown[] = [];
    const sanitized = await executeProjectCopilot({ id: 'sanitize_draft', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
      input: { prompt: '帮我做一期海报工具的宣传视频，先出脚本。', context: { history: [], brief: {} },
        projectVideoResearch: { urls: [], inferIntent: true, chinese: true, creativeSkills: [installed] } } },
      { onEvent: async event => { sanitizeEvents.push(event.metadata?.kind); } });
    const fixed = sanitized.result.videoDraft as { creativeSkill: { commit: string; entrySha256: string; style: Record<string, unknown> };
      direction: { targetSeconds?: number }; narration: string[]; beats: Array<Record<string, unknown>> };
    assert.ok(fixed, 'a draft with only shape mistakes must be accepted');
    assert.equal(writingCalls, 1, 'no retry is needed after sanitizing');
    assert.ok(!sanitizeEvents.includes('draft_retry'));
    assert.equal(fixed.creativeSkill.commit, installed.commit);
    assert.equal(fixed.creativeSkill.entrySha256, installed.entrySha256);
    assert.equal(fixed.creativeSkill.style.junk, undefined);
    assert.equal(fixed.direction.targetSeconds, undefined);
    assert.equal(fixed.beats[0]!.extra, undefined);
    assert.deepEqual(fixed.narration, sanitizeBeats.map(beat => beat.narration));
    assert.equal((sanitized.result.draftReview as { critic?: { status: string } }).critic?.status, 'passed');
    assert.ok(criticCalls2 >= 1);
  }

  // Facts follow the brief: a repository link given in the brief is read when the routed action is a draft,
  // and the topic background search uses the brief topic, not a confirmation such as "默认假设都同意".
  {
    const seen: string[] = [];
    let writerContext = '';
    globalThis.fetch = async (input, init) => {
      const address = new URL(String(input));
      seen.push(address.hostname + address.pathname);
      if (address.hostname === 'raw.githubusercontent.com') return new Response('Nod is an open source personal agent from n8n. It runs on your machine and asks before it acts.');
      if (address.hostname.endsWith('wikipedia.org')) return Response.json({ query: { search: [] } });
      const messages = JSON.parse(String(init?.body)).messages;
      const system = String(messages[0].content);
      if (system.includes('script critic')) return Response.json({ choices: [{ message: { content: JSON.stringify({ reply: 'ok', scriptQa: {
        restatement: 'Nod 替你跑腿', hookPaid: true, scores: { information: 4, clarity: 4, rhythm: 4, listenability: 4, ending: 4 }, issues: [] } }) } }] });
      if (system.includes('videoIntent')) return Response.json({ choices: [{ message: { content: JSON.stringify({ reply: '出稿。', videoIntent: { action: 'draft' } }) } }] });
      writerContext = String(messages.at(-1).content);
      return Response.json({ choices: [{ message: { content: JSON.stringify({ reply: '已起草。', videoDraft: { title: 'Nod 拆解',
        narration: ['杂活交给它，你只管点头。', 'n8n 开源的本机助手 Nod，动手前先问你。'], visual: ['桌面', '确认弹窗'] } }) } }] });
    };
    const briefRepo = 'https://github.com/n8n-io/nod';
    const fromBrief = await executeProjectCopilot({ id: 'brief_urls', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
      input: { prompt: 'User request:\n默认假设都同意，请直接出口播脚本和分镜。',
        context: { history: [], brief: { topic: 'n8n Nod 深度拆解', objective: '深度拆解 Nod，仓库 ' + briefRepo } },
        projectVideoResearch: { urls: [], briefUrls: [briefRepo], inferIntent: true, chinese: true } } }, {});
    assert.ok(seen.some(entry => entry.startsWith('raw.githubusercontent.com/n8n-io/nod')), `brief repository was not read: ${seen.join(', ')}`);
    assert.match(writerContext, /"verifiedOfficialSources":\[\{/);
    assert.equal((fromBrief.result.research as { sources: unknown[] }).sources.length, 1);
    // With official sources the draft is grounded in them; no topic background search runs on a confirmation sentence.
    assert.ok(!seen.some(entry => entry.includes('wikipedia')), `unexpected background search: ${seen.join(', ')}`);

    // Even when the router picks a name search, links the user supplied win over guessing by name.
    seen.length = 0;
    const routeDiscover = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const body = init?.body ? String(init.body) : '';
      if (body.includes('videoIntent')) return Response.json({ choices: [{ message: { content: JSON.stringify({ reply: '查仓库。', videoIntent: { action: 'discover', subject: 'n8n-io nod' } }) } }] });
      return routeDiscover(input, init);
    };
    const viaDiscover = await executeProjectCopilot({ id: 'brief_urls_discover', workspaceId: 'workspace_1', kind: 'project_copilot', status: 'running',
      input: { prompt: '按新规则出口播脚本和分镜。', context: { history: [], brief: { topic: 'n8n Nod 深度拆解' } },
        projectVideoResearch: { urls: [], briefUrls: [briefRepo], inferIntent: true, chinese: true } } }, {});
    assert.ok(!seen.some(entry => entry.includes('/search/repositories')), `name search should not run: ${seen.join(', ')}`);
    assert.equal((viaDiscover.result.research as { sources: unknown[] }).sources.length, 1);
  }
} finally {
  globalThis.fetch = originalFetch;
  if (originalModel === undefined) delete process.env.MAXSOCIAL_COPILOT_MODEL;
  else process.env.MAXSOCIAL_COPILOT_MODEL = originalModel;
  if (originalPort === undefined) delete process.env.MAXSOCIAL_COPILOT_PORT;
  else process.env.MAXSOCIAL_COPILOT_PORT = originalPort;
}

{
  const template = readRemotionTemplate('product-capture-promo')!;
  const narration = [
    '这次交付包括方案、测试、评审和验收。今天看看怎么协作。',
    '打开工作台，检出项目仓库，分派给不同角色。接着组织成流程：方案、实现、评审、测试和人工审批。',
    '能力卡：角色分离、人在回路、流程复用、过程可追溯。',
    '团队可以把结果带回自己的项目。'
  ];
  const timing = Array.from(remotionNarration(narration), (_, index) => ({ start: index / 5, end: (index + 1) / 5 }));
  const images = [
    { label: '流程设计器', description: '评审、测试、人工审批' },
    { label: '工作台', description: '仓库、任务、项目' }
  ].map(({ label, description }, i) => ({ path: `assets/example-${i}.webp`, url: `https://raw.githubusercontent.com/example/tool-${i}/main/evidence.webp`,
    sha256: '0'.repeat(64), title: label, description }));
  const plan = { template, title: '示例项目', narration, visual: ['流程', '界面'], sources: ['https://github.com/example/widget'], language: 'zh' as const };
  const episode = buildRemotionEpisode(plan, timing, timing.length / 5, images);
  const original = { chapters: [{
    id: 'scene-1', start: 0, end: 4, title: '原镜头', layout: 'single', source: '', summary: '',
    evidence: [], items: []
  }], storyboard: [{ shotId: 'scene-1', start: 0, end: 4, spoken: '先测试，再评审。', status: 'template_graphic', materials: [] }],
  materials: [], warnings: 0 };
  const repairCues = [{ text: '先测试，再评审。', startMs: 0, endMs: 4000, timestampMs: null, confidence: null, section: 0,
    words: Array.from('先测试，再评审。', (text, i) => ({ text, startMs: i * 500 })) }];
  const change = { first: 0, last: 0, title: '交付流程', reason: '补足随口播变化的步骤', mode: 'diagram' as const,
    cues: [{ caption: 0, phrase: '测试', label: '测试', detail: '检查执行结果', icon: 'terminal' as const },
      { caption: 0, phrase: '评审', label: '评审', detail: '检查修改', icon: 'approval' as const }] };
  const repaired = applyEditorialRepairs(original, [change], repairCues, plan);
  assert.deepEqual(repaired.chapters[0]!.highlights?.map(cue => cue.at), [0, 2.5]);
  assert.equal(repaired.chapters[0]!.end, 4);
  assert.equal(original.chapters[0]!.title, '原镜头');
  assert.throws(() => applyEditorialRepairs(original, [{ ...change, mode: 'guided', asset: 'assets/missing.webp' }], repairCues, plan));
  assert.throws(() => applyEditorialRepairs(original, [{ ...change, cues: [{ ...change.cues[0]!, phrase: '不在原稿' }] }], repairCues, plan));
  const demoMaterial = { path: 'assets/official-demo.mp4', title: '官方演示', description: '真实操作', kind: 'official_demo' as const,
    url: 'https://github.com/user-attachments/assets/example', sha256: '0'.repeat(64), duration: 80, ratio: 16 / 9 };
  const withDemo = { ...original, materials: [demoMaterial] };
  const footageChange = { ...change, mode: 'footage' as const, asset: demoMaterial.path, from: 24 };
  const footageRepair = applyEditorialRepairs(withDemo, [footageChange], repairCues, plan);
  assert.equal(footageRepair.chapters[0]!.items[0]!.mediaStart, 24);
  assert.equal(footageRepair.chapters[0]!.items[0]!.mediaEnd, 28);
  assert.throws(() => applyEditorialRepairs(withDemo, [{ ...footageChange, from: 78 }], repairCues, plan));
  const [opening] = episode.chapters;
  assert.equal(opening.layout, 'cards');
  assert.deepEqual(opening.cards?.map(card => card.label), ['方案', '测试', '评审', '验收']);
  assert.ok(episode.chapters.every((chapter, index) => chapter.start === (episode.chapters[index - 1]?.end ?? 0)));
  const recap = episode.chapters.slice(1).find(chapter => chapter.layout === 'cards');
  assert.deepEqual(recap?.cards?.map(card => card.label), ['角色分离', '人在回路', '流程复用', '过程可追溯']);
  assert.ok(recap && recap.cards && recap.cards.every((card, index) => index === 0 || card.at > recap.cards![index - 1].at));
  assert.ok(episode.chapters.some(chapter => chapter.cards?.map(card => card.label).join() === '方案,实现,评审,测试,人工审批'));
  for (const removed of ['capability-card-roundup', 'three-input-demo', 'visual-archive-tour']) assert.equal(readRemotionTemplate(removed), undefined);
  for (const [id, openingLayout, valid] of [
    ['comic-product-comparison', 'comic-panel', ['comic-panel', 'single', 'split', 'cards']],
    ['trending-blue-grid-remotion', 'steps', ['leaderboard', 'single', 'split', 'steps', 'matrix']],
    ['product-capture-promo', 'cards', ['cards', 'single', 'split', 'steps']]
  ] as const) {
    const rendered = buildRemotionEpisode({ ...plan, template: readRemotionTemplate(id)! }, timing, timing.length / 5, images);
    assert.equal(rendered.chapters[0].layout, openingLayout);
    assert.ok(rendered.chapters.every((chapter, index) => (valid as readonly string[]).includes(chapter.layout) &&
      chapter.start === (rendered.chapters[index - 1]?.end ?? 0) && chapter.end > chapter.start));
    assert.deepEqual(rendered.captions.map(({ words, ...cue }) => {
      assert.equal(words?.map(word => word.text).join(''), cue.text);
      return cue;
    }), episode.captions.map(({ words: _words, ...cue }) => cue));
    if (id === 'trending-blue-grid-remotion') {
      assert.equal(Object.hasOwn(rendered, 'ranking'), false);
      assert.ok(rendered.chapters.every(chapter => !Object.hasOwn(chapter, 'rank')));
      const ranking = images.map((image, i) => ({ url: `https://github.com/example/tool-${i}`, label: image.title, rank: i + 1 }));
      const ranked = buildRemotionEpisode({ ...plan, sources: ranking.map(entry => entry.url), ranking,
        template: readRemotionTemplate(id)! }, timing, timing.length / 5, images);
      assert.equal(ranked.chapters[0].layout, 'leaderboard');
      assert.ok(ranked.chapters.slice(1).some(chapter => Object.hasOwn(chapter, 'rank')));
    }
  }
}

// Resilient JSON repair: unescaped inner ASCII double quotes inside LLM string values must still parse cleanly.
const malformed = '{"reply":"已改写，全程不显示"无截图/仅示意"等提示字。","changes":{"topic":"黄仁勋创业回顾"},"guidance":{"phase":"plan_ready","plan":{"title":"黄仁勋创业回顾","summary":"去掉"仅示意"水印","steps":[{"title":"确认","details":"核对内容","checkpoint":"通过"}],"deliverables":["9:16 成片"],"assumptions":["全程不显示"无截图/仅示意"等文字"]}}}';
const repaired = parseCopilotJson(malformed);
assert.equal(repaired?.reply, '已改写，全程不显示"无截图/仅示意"等提示字。');
assert.equal((repaired?.changes as { topic?: string } | undefined)?.topic, '黄仁勋创业回顾');
assert.equal((repaired?.guidance as { phase?: string } | undefined)?.phase, 'plan_ready');

// Topic background query extraction must strip system preamble and extract the real user subject.
const wrappedPrompt = 'For questions about configured AI tools, use creationTools from the current workspace context.\n\nUser request:\n做一期为什么 Rust 正在重塑前端构建工具的 25 秒短视频';
assert.equal(extractBackgroundQuery(wrappedPrompt).includes('creationTools'), false);
assert.equal(extractBackgroundQuery(wrappedPrompt).includes('Rust'), true);

console.log('project copilot tests passed');
