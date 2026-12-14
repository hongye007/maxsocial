import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { runRuntimeTick } from '../../apps/runtime-cli/src/runtime-runner.js';

const { API_URL: api, WEB_URL: web, VS02_FIXTURE_DIR: fixture, VS02_EVIDENCE_DIR: evidence } = process.env;
assert.ok(api && web && fixture && evidence);
for(const url of [api,web])assert.equal(new URL(url).hostname,'127.0.0.1');
const session = JSON.parse(await readFile(fixture + '/stage2-session.json','utf8'));
const runtime = JSON.parse(await readFile(fixture + '/stage3-runtime.json','utf8'));
const { results } = JSON.parse(await readFile(evidence + '/result.json','utf8'));
const config = { ...runtime.config, apiUrl: api };
const path = (projectId: string) => api+'/workspaces/'+session.workspaceId+'/content-projects/'+projectId;

async function call(route: string, body?: unknown, expected = body ? 201 : 200, key = randomUUID()) {
  const response = await fetch(route, {
    method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer '+session.token, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: body ? JSON.stringify(body) : undefined
  });
  assert.equal(response.status,expected,await response.clone().text());
  return response.json();
}
const tick = () => runRuntimeTick(config,{providerManifest:runtime.providers});
const workspace=api+'/workspaces/'+session.workspaceId;
await tick();
const topic='Amber lantern editing workshop';
const created=await call(workspace+'/content-project-intakes',{sources:[],briefDraft:{
  topic,objective:'Evaluate internal layouts',audience:'Internal reviewers',coreArgument:'Versioned project decisions remain traceable',
  creationPreset:'free-image-v1',format:'image',platforms:['youtube']
}});
const project=created.projectId;
const root=path(project);
const material=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=320x400','-frames:v','1','-threads','1','-f','image2pipe','-c:v','png','-']).toString('base64');
const planInput=(revisionId:string)=>({revisionId,materials:{images:[material],copy:'Internal Copilot production verification'}});
async function render(context){
  const revision=context.project.headRevision;
  const confirmed=await call(root+'/revisions/'+revision.id+'/confirm',{expectedGeneration:context.project.generation,
    expectedDigest:revision.contentDigest,reason:'Confirm Brief for internal acceptance'});
  const plan=await call(root+'/native-production-plans',planInput(revision.id));
  const grant=await call(workspace+'/capability-grants',{planId:plan.planId,planDigest:plan.planDigest,explicitConfirmation:true});
  const run=await call(api+'/content-project-media-tasks',{workspaceId:session.workspaceId,projectId:project,contractVersion:'ms20-domain.v1',
    grantId:grant.grantId,planDigest:plan.planDigest,expectedGeneration:confirmed.generation,requestKey:randomUUID()});
  const outcome=await tick();
  assert.equal(outcome.status,'completed',JSON.stringify(outcome));
  assert.equal(outcome.taskId,run.task.id);
  return run.task.id;
}
await render(await call(root+'/context'));
const before = await call(path(project)+'/context');
assert.equal((await call(path(project)+'/messages')).executionAvailable,true);
async function send(content: string) {
  const id = randomUUID(), url=path(project)+'/messages', body={content,clientMessageId:id,respond:true};
  const submitted = await call(url,body,201,id);
  assert.ok(submitted.taskId);
  assert.deepEqual(await call(url,body,201,id),submitted);
  for(let i=0;i<12;i++) {
    const outcome=await tick();
    if('taskId' in outcome && outcome.taskId===submitted.taskId){assert.equal(outcome.status,'completed',JSON.stringify(outcome));break;}
    assert.ok(i<11,'Copilot task was not claimed');
  }
  const thread = await call(url);
  assert.equal(thread.tasks.find(t=>t.id===submitted.taskId)?.status,'completed');
  const reply = thread.messages.find(m=>m.taskId===submitted.taskId && m.role==='assistant');
  assert.ok(reply?.content);
  return {thread,reply,taskId:submitted.taskId};
}
const discussion=await send('What is the current exact topic of the current Brief? Quote it verbatim from the brief.');
assert.ok(discussion.reply.content.includes(topic),discussion.reply.content);
const audience=before.project.headRevision.brief.audience==="Independent creators"?"Editorial teams":"Independent creators";
const proposal=await send('Explicitly edit the Brief audience. Return JSON only: '+JSON.stringify({reply:'I propose a new audience.',changes:{audience}}));
const diff=proposal.thread.proposals.find(p=>p.taskId===proposal.taskId);
assert.ok(diff,proposal.reply.content);
assert.deepEqual(diff.changes,[{field:'audience',before:before.project.headRevision.brief.audience,after:audience}]);
assert.equal((await call(path(project)+'/context')).project.headRevisionId,before.project.headRevisionId);
const apply = '/copilot-proposals/'+proposal.taskId+'/apply';
await call(path(results[1].projectId)+apply,{expectedGeneration:proposal.thread.generation},404);
const browser=await chromium.launch();
let applied;
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.addInitScript(s=>{
    localStorage.setItem('maxsocial.authToken',s.token);
    localStorage.setItem('maxsocial.workspaceId',s.workspaceId);
    document.cookie='maxsocial-locale=zh-CN; path=/';
  },session);
  await page.goto(web+'/projects?projectId='+project);
  await page.getByRole('button',{name:'运行记录',exact:true}).click();
  const panel=page.getByRole('region',{name:'项目对话'});
  await panel.getByText('查看简报修改提议',{exact:true}).last().click();
  await expect(panel.getByText('新值 · '+audience,{exact:true}).last()).toBeVisible();
  await page.screenshot({path:evidence+'/copilot-brief-proposal.png'});
  const response=page.waitForResponse(r=>r.url()===path(project)+apply&&r.request().method()==='POST');
  await panel.getByRole('button',{name:'确认应用为简报草稿',exact:true}).click();
  const result=await response;
  assert.equal(result.status(),201);
  applied=await result.json();
}finally{await browser.close();}
const after=await call(path(project)+'/context');
assert.equal(after.project.headRevisionId,applied.revisionId);
assert.equal(after.project.confirmedRevisionId,before.project.confirmedRevisionId);
assert.equal(after.project.headRevision.brief.audience,audience);
assert.ok(after.nativeBriefImpact.changes.some(change=>change.field==='audience'));
assert.deepEqual(after.files,before.files);
await call(path(project)+apply,{expectedGeneration:after.project.generation},409);
await call(root+'/native-production-plans',planInput(applied.revisionId),409);
const taskId=await render(after);
const produced=await call(root+'/context');
assert.ok(produced.files.some(f=>f.version.taskId===taskId&&f.version.projectRevisionId===applied.revisionId));
assert.ok(before.files.every(old=>produced.files.some(f=>f.version.id===old.version.id&&f.version.sha256===old.version.sha256)));
console.log('PASS real local inference, project context, task idempotency, proposal application, stale and cross-project rejection, and authorized Runtime render with unchanged historical files');
