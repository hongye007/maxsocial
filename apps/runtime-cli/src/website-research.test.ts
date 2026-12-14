import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { publicWebsiteTarget, websiteResearchSkill, websiteResearchTargets } from '@maxsocial/shared';
import { publicWebAddress, WebsiteTools, websiteToolsAvailable, type readWebsiteBytes } from './website-tools.js';
import { prepareWebsiteSkill } from './website-research.js';
import { stageWebsiteEvidence } from './website-materials.js';
import type { lookup } from 'node:dns/promises';
import type { AgentTask } from './runtime-client.js';

for (const value of ['http://example.com', 'https://localhost', 'https://127.0.0.1', 'https://service.internal', 'https://user:password@example.com', 'https://example.com:8443']) assert.equal(publicWebsiteTarget(value), undefined);
assert.deepEqual(websiteResearchTargets(['介绍 https://example.com/tool，看看怎么用。']), ['https://example.com/tool']);
assert.deepEqual(websiteResearchTargets(['https://github.com/owner/repo']), []);
assert.deepEqual(websiteResearchTargets(['做一期 pro.omilic.com 介绍']), ['https://pro.omilic.com/']);
assert.deepEqual(websiteResearchTargets(['看看 docs.example.com/guide?q=1。']), ['https://docs.example.com/guide?q=1']);
assert.deepEqual(websiteResearchTargets(['联系 user@pro.omilic.com，读取 README.md、result.png']), []);
assert.deepEqual(websiteResearchTargets(['http://example.com https://localhost app.internal example.com:8443']), []);
assert.deepEqual(websiteResearchTargets(['pro.omilic.com https://pro.omilic.com/']), ['https://pro.omilic.com/']);
assert.deepEqual(websiteResearchTargets(['介绍 pro.omilic.com.']), ['https://pro.omilic.com/']);
const resolver = (address: string) => (async () => [{ address, family: address.includes(':') ? 6 : 4 }]) as unknown as typeof lookup;
await assert.rejects(publicWebAddress('https://example.com', undefined, resolver('127.0.0.1')), /private or reserved/);
await assert.rejects(publicWebAddress('https://example.com', undefined, resolver('::ffff:127.0.0.1')), /private or reserved/);
assert.equal((await publicWebAddress('https://example.com', undefined, resolver('93.184.216.34'))).address, '93.184.216.34');

assert.equal((await publicWebAddress('https://example.com', undefined, resolver('198.18.0.2'), resolver('93.184.216.34'))).address, '93.184.216.34');
await assert.rejects(publicWebAddress('https://example.com', undefined, resolver('198.18.0.2'), resolver('10.0.0.1')), /private or reserved/);
await assert.rejects(publicWebAddress('https://example.com', undefined, resolver('127.0.0.1'), resolver('93.184.216.34')), /private or reserved/);

const root = await mkdtemp(join(tmpdir(), 'maxsocial-website-test-'));
const origin = 'https://research-fixture.example.com';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
const html = `<html><head><meta charset="utf-8"><title>Research fixture</title></head><body><h1>Public product</h1><p>A public tool for collecting visual references and inspecting useful examples.</p><img src="/picture.png" alt="Product example"><button type="button" onclick="document.querySelector('#detail').hidden=false">查看说明</button><p id="detail" hidden>Official detail: collect references and inspect examples without submitting a job.</p><button type="button">发布内容</button><button type="button" aria-label="Language" onclick="document.querySelector('#languages').hidden=false">Language</button><div id="languages" role="listbox" hidden><div role="option" tabindex="0" onclick="document.querySelector('h1').textContent='中文产品';document.querySelector('#languages').hidden=true">简体中文</div><div role="option" tabindex="0">发布内容</div></div></body></html>`;
let networkReads = 0;
const reader: typeof readWebsiteBytes = async url => { networkReads++; return { status: 200, url, type: url.endsWith('.png') ? 'image/png' : 'text/html', headers: { 'content-type': url.endsWith('.png') ? 'image/png' : 'text/html' }, bytes: url.endsWith('.png') ? png : Buffer.from(html) }; };
const tools = new WebsiteTools([origin], join(root, 'source/workdir'), undefined, reader);
try {
  const previousConfig = process.env.MAXSOCIAL_RUNTIME_CONFIG;
  process.env.MAXSOCIAL_RUNTIME_CONFIG = join(root, 'runtime.json');
  try {
    const installed = await prepareWebsiteSkill('workspace-a');
    assert.equal(installed.reused, false);
    const reused = await prepareWebsiteSkill('workspace-a');
    assert.equal(reused.reused, true); assert.equal(reused.path, installed.path);
    assert.equal(createHash('sha256').update(await readFile(reused.path)).digest('hex'), websiteResearchSkill.sha256);
    await writeFile(reused.path, 'modified Skill');
    await assert.rejects(prepareWebsiteSkill('workspace-a'), /modified/);
  } finally { if (previousConfig === undefined) delete process.env.MAXSOCIAL_RUNTIME_CONFIG; else process.env.MAXSOCIAL_RUNTIME_CONFIG = previousConfig; }
  const raw = await tools.read(origin);
  assert.match(raw.text, /collecting visual references/);
  assert.equal(raw.links.length, 0);
  await assert.rejects(tools.read('https://another.example.com'), /outside/);
  const browserReady = websiteToolsAvailable();
  if (browserReady) {
  await tools.open(origin);
  const initial = [...tools.observed.values()].at(-1)!;
  assert.doesNotMatch(initial.text, /Official detail:/);
  const view = initial.controls!.find(control => control.text === '查看说明')!;
  const result = await tools.click(view.ref);
  assert.match(result.text, /Official detail:/);
  const write = result.controls!.find(control => control.text === '发布内容')!;
  await assert.rejects(tools.click(write.ref), /write or account/);
  const language = result.controls!.find(control => control.text === 'Language')!;
  const languages = await tools.click(language.ref);
  const chinese = languages.controls!.find(control => control.role === 'option' && control.text === '简体中文');
  assert(chinese, 'Language options must be actionable, not only the combobox trigger');
  const forbiddenOption = languages.controls!.find(control => control.role === 'option' && control.text === '发布内容')!;
  await assert.rejects(tools.click(forbiddenOption.ref), /write or account/);
  const localized = await tools.click(chinese.ref);
  assert.match(localized.text, /中文产品/);
  await tools.capture('Expanded product instructions');
  } else console.log('Optional Chromium integration skipped: no browser installed.');
  await tools.image(origin + '/picture.png', 'Observed product image');
  await assert.rejects(tools.image(origin + '/not-observed.png', 'Invented image'), /observed/);
  assert.equal(tools.assets.length, browserReady ? 2 : 1);
  const evidence = { workspaceId: 'workspace-a', taskId: 'source', skill: { id: websiteResearchSkill.id, version: websiteResearchSkill.version, sha256: websiteResearchSkill.sha256 },
    summary: 'A fixture product', facts: [], assets: tools.assets, gaps: [] };
  await mkdir(join(root, 'source/workdir/research'), { recursive: true });
  await writeFile(join(root, 'source/workdir/research/research.json'), JSON.stringify({ ...evidence, observations: [], actions: [] }));
  const destination = join(root, 'production/workdir/remotion/public/assets');
  await mkdir(destination, { recursive: true });
  const task = { workspaceId: 'workspace-a', input: { websiteEvidence: evidence, websiteResearchTaskId: 'source' } } as unknown as AgentTask;
  const staged = await stageWebsiteEvidence(task, join(root, 'production/workdir'), destination);
  assert.equal(staged?.images.length, tools.assets.length);
  const bytes = await readFile(join(destination, staged!.images[0].path.split('/').at(-1)!));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), tools.assets[0].sha256);
  await assert.rejects(stageWebsiteEvidence({ ...task, workspaceId: 'workspace-b' }, join(root, 'production/workdir'), destination), /workspace/);
  await writeFile(join(root, 'source/workdir', tools.assets[0].path), 'tampered');
  await assert.rejects(stageWebsiteEvidence(task, join(root, 'production/workdir'), destination), /hash mismatch/);
  assert.ok(networkReads > 0);
  console.log('Website reader, real browser, read-only actions, provenance handoff and tamper checks passed');
} finally { await tools.close(); await rm(root, { recursive: true, force: true }); }
