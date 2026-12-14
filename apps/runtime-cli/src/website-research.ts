import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { publicWebsiteTarget, websiteResearchEvidenceSchema, websiteResearchSkill, type ProjectResearchResult } from '@maxsocial/shared';
import { z } from 'zod';
import { resolveConfigPath } from './config.js';
import { executeLocalCliAgentTask } from './local-cli-agent-executor.js';
import { WebsiteTools } from './website-tools.js';
import type { RuntimeExecutionOptions } from './mock-executor.js';
import type { AgentTask } from './runtime-client.js';
import { bundledSkillPath } from './bundled-skills.js';

const toolCall = z.discriminatedUnion('tool', [
  z.object({ tool: z.literal('read_page'), url: z.string().max(1000) }),
  z.object({ tool: z.literal('browser_open'), url: z.string().max(1000) }),
  z.object({ tool: z.literal('browser_click'), ref: z.string().regex(/^e\d+$/) }),
  z.object({ tool: z.literal('browser_scroll'), direction: z.enum(['up', 'down']) }),
  z.object({ tool: z.literal('browser_snapshot') }),
  z.object({ tool: z.literal('browser_capture'), label: z.string().trim().min(1).max(80) }),
  z.object({ tool: z.literal('browser_record_start'), label: z.string().trim().min(1).max(80) }),
  z.object({ tool: z.literal('browser_record_stop') }),
  z.object({ tool: z.literal('collect_image'), url: z.string().max(1000), label: z.string().trim().min(1).max(80) }),
  z.object({ tool: z.literal('finish'), summary: z.string().max(3000), gaps: z.array(z.string().max(500)).max(12),
    facts: z.array(z.object({ claim: z.string().min(1).max(500), source: z.string().max(1000), quote: z.string().min(4).max(700) })).max(20) })
]);
const normalize = (text: string) => text.replace(/\s+/gu, ' ').trim();

export async function prepareWebsiteSkill(workspaceId: string) {
  if (!/^[a-z\d_-]{1,100}$/iu.test(workspaceId)) throw Error('Invalid website research workspace.');
  const bytes = await readFile(bundledSkillPath('website-research'));
  if (createHash('sha256').update(bytes).digest('hex') !== websiteResearchSkill.sha256) throw Error('Bundled website research Skill hash mismatch.');
  const directory = join(dirname(resolveConfigPath()), 'skills', workspaceId, websiteResearchSkill.id, websiteResearchSkill.version + '-' + websiteResearchSkill.sha256.slice(0, 12));
  const path = join(directory, 'SKILL.md');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const saved = await readFile(path).catch(() => null);
  if (saved && createHash('sha256').update(saved).digest('hex') !== websiteResearchSkill.sha256) throw Error('Installed website research Skill was modified.');
  if (!saved) await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
  return { path, text: bytes.toString('utf8'), reused: Boolean(saved) };
}

export async function researchWebsite(task: AgentTask, url: string, options: RuntimeExecutionOptions): Promise<ProjectResearchResult> {
  const root = publicWebsiteTarget(url);
  if (!root || !options.cwd) throw Error('Website research requires a public URL and a task workspace.');
  const expected = (task.input.projectVideoResearch as { websiteSkill?: typeof websiteResearchSkill } | undefined)?.websiteSkill;
  if (!expected || expected.id !== websiteResearchSkill.id || expected.version !== websiteResearchSkill.version || expected.sha256 !== websiteResearchSkill.sha256) throw Error('The website Skill version is not locked for this task.');
  const skill = await prepareWebsiteSkill(task.workspaceId);
  const tools = new WebsiteTools([root], options.cwd, options.signal);
  const history: unknown[] = [];
  let deliveryReviewed = false;
  let finished: z.infer<typeof toolCall> & { tool: 'finish' } | undefined;
  const emit = (label: string, status: 'running' | 'completed' | 'failed', kind = 'website_research') => options.onEvent?.({
    level: status === 'failed' ? 'warning' : 'info', message: label,
    metadata: { progress: true, category: 'plan', kind, itemId: kind, status, label, skillId: websiteResearchSkill.id, skillVersion: websiteResearchSkill.version, skillSha256: websiteResearchSkill.sha256 }
  });
  await mkdir(join(options.cwd, 'research'), { recursive: true });
  await emit(`已加载网站调研 Skill v${websiteResearchSkill.version}，${skill.reused ? '复用' : '准备'}工作区内的锁定版本。`, 'running');
  try {
    for (let round = 0; round < 18; round++) {
      options.signal?.throwIfAborted();
      const observed = [...tools.observed.values()].slice(-4).map(page => ({ url: page.url, title: page.title, text: page.text.slice(0, 1600), links: page.links.slice(0, 12), images: page.images.slice(0, 16) }));
      const run = await executeLocalCliAgentTask({ ...task, kind: 'local_cli_agent', input: {
        preferredProviderId: task.input.preferredProviderId, cliModels: task.input.cliModels,
        agentName: '网站调研 Agent', outputContract: 'project_json',
        instructions: skill.text + '\nThis Runtime executes your browser and web-reading requests. Return exactly one JSON tool call, never shell commands or a final prose reply. Available calls: '
          + '{"tool":"read_page","url":"https://..."}, {"tool":"browser_open","url":"https://..."}, {"tool":"browser_click","ref":"e1"}, {"tool":"browser_scroll","direction":"down"}, {"tool":"browser_snapshot"}, {"tool":"browser_capture","label":"descriptive label"}, {"tool":"browser_record_start","label":"what the interaction demonstrates"}, {"tool":"browser_record_stop"}, {"tool":"collect_image","url":"observed image URL","label":"descriptive label"}, '
          + '{"tool":"finish","summary":"grounded product summary","facts":[{"claim":"supported claim","source":"observed page URL","quote":"verbatim passage in its text"}],"gaps":["specific unverified evidence"]}. '
          + 'Match public-interface evidence to objective.contentLanguage and the latest user language preference. If the site offers that language, use its observed language control or official localized link before capturing interface states. Verify the visible labels actually switched. Prefer localized screenshots, interactions and feature names for the narration; retain product/brand names. Do not fabricate translated UI, guess locale URLs or repeatedly collect the default English interface. If the site has no supported localized version, record that specific limitation and keep the genuine original. '
          + 'Choose the next useful action from the observations. Read only the supplied site. Browser and captured images are available; use them to collect relevant real visual evidence for the requested content. If read_page returns a JavaScript shell, use browser_open. Before finishing, inspect the actual interface and capture useful states when publicly available. When the content needs a real operation (switching a tab, filtering, opening a detail), call browser_record_start, perform one to four browser_click or browser_scroll actions on public read-only controls, then browser_record_stop; the Runtime trims idle time and logs where each click landed. Stop repeating a failed action after a useful alternative has also failed; record the specific gap. The remaining tool-call budget is ' + (18 - round) + '.',
        prompt: JSON.stringify({ objective: { request: String(task.input.prompt ?? '').split('User request:\n').at(-1),
          brief: (task.input.context as { brief?: unknown } | undefined)?.brief,
          contentLanguage: (task.input.context as { brief?: { language?: string } } | undefined)?.brief?.language
            ?? ((task.input.projectVideoResearch as { chinese?: boolean } | undefined)?.chinese ? 'zh-CN' : undefined),
          materialRecovery: (task.input.context as { materialRecovery?: unknown } | undefined)?.materialRecovery,
          currentVideoDraft: (task.input.context as { currentVideoDraft?: unknown } | undefined)?.currentVideoDraft,
          history: ((task.input.context as { history?: unknown[] } | undefined)?.history ?? []).slice(-8) }, root, latest: history.at(-1), observations: observed,
          assets: tools.assets.map(asset => ({ ...asset, description: asset.description.slice(0, 90) })),
          recentActions: history.slice(-5).map(item => ({ call: (item as { call?: unknown }).call, error: (item as { error?: unknown }).error })) }).slice(0, 42000)
      } }, { ...options, readOnlyAgent: true, agentSkill: { name: websiteResearchSkill.id, path: skill.path, env: process.env },
        visualReferences: tools.assets.filter(asset => asset.method === 'browser_capture').slice(-2).map(asset => join(options.cwd!, asset.path)) });
      let call: z.infer<typeof toolCall>;
      try {
        const text = String(run.result.displayText ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/gu, '');
        call = toolCall.parse(JSON.parse(text));
      } catch {
        history.push({ error: 'Return a valid single JSON tool call using the documented fields.' }); continue;
      }
      if (call.tool === 'finish') {
        if (!history.some(item => (item as { call?: unknown }).call)) { history.push({ error: 'Inspect the supplied website using an available tool before finishing. The root URL and project request are provided; configuration fields are not prerequisites for website research.' }); continue; }
        if (!deliveryReviewed && round < 17) {
          deliveryReviewed = true;
          history.push({ proposedReport: call, deliveryReview: 'Review delivery readiness against the content objective, including interface language. If an official localized interface is available for the content language, capture its relevant states and use its real labels rather than default English evidence. Report a genuine localization limitation if it is unavailable. Review delivery readiness against the content objective. Resolve public reading and visual-evidence gaps with the available tools now, especially a page already open that only needs a capture. Do not defer a doable tool action to the user or to a later phase. Collect semantically different evidence for the story rather than repeated copies. Only keep gaps genuinely blocked by unavailable public evidence, login, private originals, or disabled operations. Choose the next useful tool, or finish again only when those checks are satisfied.' });
          await emit('Agent 正在交付前核对资料与画面缺口，可自行补齐的继续执行。', 'running', 'website_delivery_review');
          continue;
        }
        finished = call; break;
      }
      deliveryReviewed = false;
      const label = call.tool === 'read_page' ? '正在读取网页：' + call.url : call.tool === 'browser_open' ? '正在浏览真实页面：' + call.url
        : call.tool === 'browser_capture' ? '正在保存真实画面：' + call.label : call.tool === 'collect_image' ? '正在收集官网图片：' + call.label
        : call.tool === 'browser_click' ? '正在检查页面操作：' + call.ref
        : call.tool === 'browser_record_start' ? '正在录制真实操作：' + call.label : call.tool === 'browser_record_stop' ? '正在保存操作录屏' : '正在浏览页面内容';
      await emit(label, 'running', 'website_tool_' + round);
      try {
        const result = call.tool === 'read_page' ? await tools.read(call.url) : call.tool === 'browser_open' ? await tools.open(call.url)
          : call.tool === 'browser_click' ? await tools.click(call.ref) : call.tool === 'browser_scroll' ? await tools.scroll(call.direction)
          : call.tool === 'browser_capture' ? await tools.capture(call.label) : call.tool === 'browser_snapshot' ? await tools.inspect()
          : call.tool === 'browser_record_start' ? await tools.startRecording(call.label) : call.tool === 'browser_record_stop' ? await tools.stopRecording()
          : await tools.image(call.url, call.label);
        history.push({ call, result });
        await emit(label.replace('正在', '已'), 'completed', 'website_tool_' + round);
      } catch (error) {
        options.signal?.throwIfAborted();
        const message = error instanceof Error ? error.message.slice(0, 500) : 'Website tool failed.';
        history.push({ call, error: message });
        await emit(message, 'failed', 'website_tool_' + round);
      }
      await writeFile(join(options.cwd, 'research/tool-log.json'), JSON.stringify(history, null, 2));
    }
  } finally { await tools.close(); }
  await emit(finished ? '资料与画面交付核对完成。' : '调研达到执行预算，已保存未完成的资料与具体缺口。', finished ? 'completed' : 'failed', 'website_delivery_review');
  const observations = [...tools.observed.values()].filter(page => page.text.trim().length >= 40).slice(0, 6);
  const facts = (finished?.facts ?? []).filter(fact => tools.observed.has(fact.source) && normalize(tools.observed.get(fact.source)!.text).includes(normalize(fact.quote)));
  const evidence = websiteResearchEvidenceSchema.parse({ taskId: task.id, workspaceId: task.workspaceId,
    skill: { id: websiteResearchSkill.id, version: websiteResearchSkill.version, sha256: websiteResearchSkill.sha256 },
    summary: finished?.summary ?? 'Website inspection reached its tool budget; use the recorded observations and gaps.',
    facts, assets: tools.assets.slice(0, 24), gaps: [...(finished?.gaps ?? []), ...(!finished ? ['调研未完成最终归纳，保留已读取资料和真实画面。'] : [])].slice(0, 12) });
  await writeFile(join(options.cwd, 'research/research.json'), JSON.stringify({ ...evidence, observations, actions: history.map(item => (item as { call?: unknown }).call).filter(Boolean) }, null, 2));
  await emit(`网站调研已保存：${observations.length} 个来源、${facts.length} 项有原文依据的事实、${evidence.assets.length} 份真实画面。`, 'completed');
  return { sources: observations.map(page => ({ requestedUrl: root, url: page.url, title: page.title.slice(0, 200), content: page.text.slice(0, 12000), capturedAt: new Date().toISOString(), method: page.method })),
    missing: observations.length ? [] : [root], website: evidence };
}
