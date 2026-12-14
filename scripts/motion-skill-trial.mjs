// P3 trial harness: runs each sample through the standard template route and the built-in
// maxsocial-motion route (constrained), then records the metrics in docs/02-domain/maxsocial-motion-skill.md §9.
// Usage: node scripts/motion-skill-trial.mjs [--limit N] [--route both|template|skill] [--samples ids] [--out dir]
// Requires the local API on :4000, the seeded demo account, Docker (for task status) and an online Runtime.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import console from 'node:console';

const api = process.env.API_URL ?? 'http://localhost:4000';
const email = process.env.SEED_EMAIL ?? 'demo@maxsocial.local';
const password = process.env.SEED_PASSWORD ?? 'MaxSocial123!';
const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const limit = Number(arg('limit', '0'));
const routeArg = arg('route', 'both');
const only = arg('samples', '') ? arg('samples', '').split(',') : null;
const out = arg('out', fileURLToPath(new URL('../docs/04-quality/motion-skill-trial/' + new Date().toISOString().slice(0, 10) + '/', import.meta.url)));
const fixture = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/motion-skill-trial.json', import.meta.url)), 'utf8'));
const routes = routeArg === 'both' ? ['template', 'skill'] : [routeArg];
const samples = fixture.samples.filter(sample => (!only || only.includes(sample.id)) && (!sample.blocked || args.includes('--include-blocked'))).slice(0, limit || undefined);
for (const sample of fixture.samples.filter(sample => sample.blocked)) console.log(`skipped ${sample.id}: ${sample.blocked}`);
mkdirSync(out, { recursive: true });

function psql(sql) {
  return execFileSync('docker', ['exec', 'maxsocial-postgres', 'psql', '-U', 'maxsocial', '-d', 'maxsocial', '-At', '-c', sql], { encoding: 'utf8' }).trim();
}
const esc = value => String(value).replaceAll("'", "''");

async function json(path, body) {
  const response = await fetch(api + path, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...auth, ...(body.headers ?? {}) },
    body: JSON.stringify(body.data) });
  const text = await response.text();
  if (!response.ok) throw Error(`${path} ${response.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

const login = await fetch(api + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }) }).then(response => response.json());
const { token, workspaceId } = login;
const auth = { authorization: `Bearer ${token}` };
const base = `/workspaces/${workspaceId}`;

/** Gate: with the setting on, the copilot selects the built-in Skill; without it, the standard template library. */
// Uses the same endpoint as Settings, so the switch is audited and the trial restores whatever state it found.
async function setGate(enabled) {
  const response = await fetch(`${api}${base}/production-skill`, { method: 'PATCH', headers: { 'content-type': 'application/json', ...auth },
    body: JSON.stringify({ enabled }) });
  if (!response.ok) throw Error(`production-skill ${response.status}: ${(await response.text()).slice(0, 200)}`);
}
const initialGate = (await fetch(`${api}${base}/production-skill`, { headers: auth }).then(response => response.json())).enabled === true;
async function waitTask(taskId, timeoutMinutes) {
  const deadline = Date.now() + timeoutMinutes * 60_000;
  while (Date.now() < deadline) {
    const status = psql(`select status from "AgentTask" where id='${esc(taskId)}'`);
    if (['completed', 'failed', 'cancelled', 'interrupted'].includes(status)) return status;
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  return 'timeout';
}
const taskField = (taskId, field) => psql(`select coalesce(${field}::text,'') from "AgentTask" where id='${esc(taskId)}'`);

async function runSample(sample, route, index) {
  const started = Date.now();
  const record = { sample: sample.id, label: sample.label, request: sample.request, route, status: 'started' };
  try {
    await setGate(route === 'skill');
    const intake = await json(base + '/content-project-intakes', { data: {
      sources: [], briefDraft: { topic: sample.request, platforms: ['youtube', 'tiktok'], format: 'video', language: 'zh-CN' },
      projectName: 't' + index + route[0], startConversation: true } });
    record.projectId = intake.projectId;
    if (intake.analysis?.taskId && ['pending', 'claimed', 'running'].includes(psql(`select status from "AgentTask" where id='${esc(intake.analysis.taskId)}'`))) {
      await waitTask(intake.analysis.taskId, 10);
    }
    const content = args.includes('--open') ? sample.request + ' 这次用开放模式，允许新增本地镜头组件。' : sample.request;
    const sent = await json(`${base}/content-projects/${intake.projectId}/messages`, { data: { content, clientMessageId: randomUUID(), respond: true } });
    const draftStatus = await waitTask(sent.taskId, 25);
    record.draftStatus = draftStatus;
    record.draftSeconds = Math.round((Date.now() - started) / 1000);
    record.voiceMode = taskField(sent.taskId, "result->'videoDraft'->>'voiceMode'") || '';
    record.creativeSkill = taskField(sent.taskId, "result->'videoDraft'->'creativeSkill'->>'id'") || '';
    record.theme = taskField(sent.taskId, "result->'videoDraft'->'creativeSkill'->>'themeId'") || '';
    record.template = taskField(sent.taskId, "result->'videoDraft'->'template'->>'id'") || '';
    record.draftFailure = taskField(sent.taskId, `left(coalesce("failureReason",''),300)`);
    if (draftStatus !== 'completed') { record.status = 'draft_failed'; return record; }

    const messages = await fetch(`${api}${base}/content-projects/${intake.projectId}/messages`, { headers: auth }).then(response => response.json());
    const research = (messages.videoResearch ?? []).find(item => item.taskId === sent.taskId);
    record.canApprove = Boolean(research?.canApprove);
    if (!research?.canApprove) { record.status = 'not_approvable'; return record; }
    record.routeChosen = research.creativeSkill ? `skill:${research.creativeSkill.id}` : `template:${research.template?.id}`;

    const approval = await json(`${base}/content-projects/${intake.projectId}/remotion-approval`, { headers: auth,
      data: { draftTaskId: sent.taskId, revisionId: research.revisionId, narrationConfirmed: true, styleConfirmed: true } });
    const renderStatus = await waitTask(approval.taskId, 60);
    record.renderStatus = renderStatus;
    record.renderSeconds = Math.round((Date.now() - started) / 1000);
    record.quality = taskField(approval.taskId, "result->>'quality'");
    record.audioDuration = taskField(approval.taskId, "result->>'audioDuration'");
    record.sceneCount = taskField(approval.taskId, "result->>'sceneCount'");
    record.reviseFindings = Number(taskField(approval.taskId,
      "coalesce((select count(*) from jsonb_array_elements(result->'editorialReview'->'findings') f where f->>'severity'='revise'),0)") || 0);
    record.repairHistory = Number(taskField(approval.taskId, "coalesce(jsonb_array_length(result->'repairHistory'),0)") || 0);
    record.renderFailure = taskField(approval.taskId, `left(coalesce("failureReason",''),400)`);
    record.status = renderStatus === 'completed' ? 'rendered' : 'render_failed';
    return record;
  } catch (error) {
    record.status = 'error';
    record.error = String(error?.message ?? error).slice(0, 500);
    return record;
  } finally {
    record.elapsedSeconds = Math.round((Date.now() - started) / 1000);
  }
}

const existing = existsSync(join(out, 'results.json')) ? JSON.parse(readFileSync(join(out, 'results.json'), 'utf8')) : [];
const results = existing.filter(item => !samples.some(sample => sample.id === item.sample) || !routes.includes(item.route));
for (const sample of samples) {
  for (const route of routes) {
    console.log(`[${results.length + 1}/${samples.length * routes.length}] ${sample.id} · ${route}`);
    const record = await runSample(sample, route, results.length + 1);
    console.log(`   ${record.status} ${record.routeChosen ?? ''} ${record.quality ?? ''} ${record.renderFailure ?? record.error ?? ''}`.trim());
    results.push(record);
    writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2));
    if (existsSync(join(out, 'results.jsonl'))) continue;
  }
}
await setGate(initialGate);
writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2));
console.log('written', join(out, 'results.json'));
