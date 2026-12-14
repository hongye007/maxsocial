import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, unlink, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { loadServerEnv } from '../../packages/config/dist/index.js';
import { PrismaClient } from '../../packages/db/dist/index.js';
loadServerEnv();
const api = process.env.API_URL ?? 'http://localhost:4000'; const web = process.env.WEB_URL ?? 'http://localhost:3000';
const fixture = process.env.MAXSOCIAL_RECOVERY_TEST_VIDEO;
if (!fixture) throw new Error('Set MAXSOCIAL_RECOVERY_TEST_VIDEO to a real P0.3 MP4. No publishing occurs.');
const probe = JSON.parse((await promisify(execFile)('ffprobe', ['-v','error','-show_streams','-show_format','-of','json',fixture])).stdout);
const media = { width: probe.streams.find((entry: any) => entry.codec_type === 'video').width, height: probe.streams.find((entry: any) => entry.codec_type === 'video').height, duration: Number(probe.format.duration) };
const root = await mkdtemp(join(tmpdir(), 'maxsocial-p05-')); const db = new PrismaClient(); const stamp = Date.now();
async function call(path: string, token?: string, body?: unknown, expected = body === undefined ? 200 : 201) {
  const response = await fetch(`${api}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type':'application/json', ...(token ? {authorization:`Bearer ${token}`} : {}) }, ...(body === undefined ? {} : {body:JSON.stringify(body)}), signal:AbortSignal.timeout(15000) });
  const result = await response.json(); assert.equal(response.status, expected, `${path}: ${JSON.stringify(result)}`); return result;
}
const owner = await call('/auth/register',undefined,{name:'Recovery acceptance',email:`recovery-${stamp}@example.com`,password:'MaxSocial123!',workspaceName:'P0.5 LOCAL ONLY'});
const outsider = await call('/auth/register',undefined,{name:'Outsider',email:`recovery-outsider-${stamp}@example.com`,password:'MaxSocial123!',workspaceName:'Outside'});
const topic = await call('/topics',owner.token,{workspaceId:owner.workspaceId,title:'P0.5 fault injection — NO LIVE POST',angle:'Lease recovery',sourceType:'manual',targetPlatforms:['youtube']});
const project = await call('/content-projects',owner.token,{workspaceId:owner.workspaceId,topicId:topic.id,brief:'Controlled local recovery acceptance only.'});
const registration = await call('/agent-runtimes',owner.token,{workspaceId:owner.workspaceId,name:'Recovery acceptance worker',provider:'local-mock',capabilities:['render']});
const providers = [{providerId:'hyperframes',configured:true,capabilities:['render'],credentialMode:'none',settingKeys:[]}];
await call('/runtime/heartbeat',registration.token,{capabilities:['render'],providers});
const config = {apiUrl:api,runtimeToken:registration.token,runtimeId:registration.runtime.id,workspaceId:owner.workspaceId,name:'Recovery worker',capabilities:['render']};
const detailPath = `/workspaces/${owner.workspaceId}/content-projects/${project.id}/work-detail`;
let offline = false; let cutOnComputed = false; const dropAfter = new Set<string>(); const forwarded: string[] = [];
const proxy = createServer(async (request,response) => {
  if (offline) { request.socket.destroy(); return; }
  try {
    const chunks:Buffer[]=[];for await(const chunk of request)chunks.push(Buffer.from(chunk));const body=Buffer.concat(chunks);
    const path=request.url!;forwarded.push(path);
    const result=await fetch(`${api}${path}`,{method:request.method,headers:{authorization:String(request.headers.authorization??''),'content-type':String(request.headers['content-type']??'application/json')},...(['GET','HEAD'].includes(request.method!)?{}:{body}),signal:AbortSignal.timeout(30000)});
    const bytes=Buffer.from(await result.arrayBuffer());
    const category=path.endsWith('/claim')?'claim':path.endsWith('/complete')?'complete':path.endsWith('/artifacts')?'artifact':path.endsWith('/content')&&request.method==='PUT'?'upload':'';
    if(dropAfter.delete(category)){request.socket.destroy();return;}
    if(cutOnComputed&&path.endsWith('/events')&&body.includes('Recovery acceptance actual FFmpeg work completed.')){cutOnComputed=false;offline=true;}
    response.writeHead(result.status,{'content-type':result.headers.get('content-type')??'application/json'});response.end(bytes);
  }catch{request.socket.destroy();}
});
await new Promise<void>((resolve)=>proxy.listen(0,'127.0.0.1',resolve));
const proxyUrl=`http://127.0.0.1:${(proxy.address() as any).port}`;
const loader=createRequire(new URL('../../apps/runtime-cli/package.json',import.meta.url)).resolve('tsx');
const worker=fileURLToPath(new URL('./helpers/runtime-recovery-worker.mts',import.meta.url));
const counterFile=join(root,'executions.txt');await writeFile(counterFile,'');
function launch(mode:string){
  const file=join(root,`worker-${randomUUID()}.json`);const startedMarker=join(root,`${mode}-started`),releaseFlag=join(root,`${mode}-release`),orphanMarker=join(root,`${mode}-orphan`);
  const promise=(async()=>{await writeFile(file,JSON.stringify({config,proxyUrl,providers,artifactRoot:join(root,'artifacts'),fixture,counterFile,media,mode,startedMarker,releaseFlag,orphanMarker}),{mode:0o600});
    try{const result=await promisify(execFile)(process.execPath,['--import',loader,worker,file],{timeout:60000,maxBuffer:1024*1024});return JSON.parse(result.stdout.trim().split('\n').at(-1)!);}finally{await unlink(file).catch(()=>undefined);}})();
  return {promise,startedMarker,releaseFlag,orphanMarker};
}
async function createTask(){return call('/agent-tasks',owner.token,{workspaceId:owner.workspaceId,projectId:project.id,kind:'render',input:{preferredProviderId:'hyperframes',source:'P05 real local FFmpeg acceptance'}});}
async function state(id:string){return db.agentTask.findUniqueOrThrow({where:{id},include:{runs:true,artifacts:true,assets:true}});}
const executions=async()=> (await readFile(counterFile,'utf8')).trim().split('\n').filter(Boolean).length;
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try {
  // Lost responses AFTER commit exercise stable claim/artifact/completion keys.
  const duplicate=await createTask();dropAfter.add('claim');dropAfter.add('artifact');dropAfter.add('upload');dropAfter.add('complete');
  const first=await launch('normal').promise;assert.equal(first.status,'completed',JSON.stringify(first));
  const duplicated=await state(duplicate.id);assert.equal(duplicated.runs.length,1);assert.equal(duplicated.artifacts.length,1);assert.equal(duplicated.assets.length,1);assert.equal(await executions(),1);
  assert.ok(forwarded.filter((path)=>path.endsWith('/lease')).length>=2,'long work must renew its task lease');
  const completedAudit=await db.auditEvent.count({where:{workspaceId:owner.workspaceId,entityId:duplicate.id,action:'agent_task.completed'}});assert.equal(completedAudit,1);
  // Two separate worker processes recover only the on-disk completed output checkpoint.
  const delivery=await createTask();cutOnComputed=true;
  assert.equal((await launch('normal').promise).status,'interrupted');offline=false;
  assert.equal((await launch('forbid').promise).status,'completed');assert.equal(await executions(),2);
  const delivered=await state(delivery.id);assert.equal(delivered.runs.length,1);assert.equal(delivered.assets.length,1);
  // Expiry + explicit checkpoint retry preserves the original and fences all late callbacks.
  const original=await createTask();cutOnComputed=true;
  assert.equal((await launch('normal').promise).status,'interrupted');offline=false;
  await db.agentTask.update({where:{id:original.id},data:{leaseExpiresAt:new Date(Date.now()-1000)}});
  await call(detailPath,owner.token);assert.equal((await state(original.id)).status,'interrupted');
  const retryPath=`/workspaces/${owner.workspaceId}/agent-tasks/${original.id}/retry`;
  await call(retryPath,outsider.token,{reason:'Forbidden',mode:'checkpoint'},403);
  const retries=await Promise.all([call(retryPath,owner.token,{reason:'Restore completed checkpoint only',mode:'checkpoint'}),call(retryPath,owner.token,{reason:'Duplicate restore request',mode:'checkpoint'})]);
  assert.equal(retries[0].id,retries[1].id);assert.equal(retries[0].retryOfTaskId,original.id);assert.equal(retries[0].attempt,2);
  const old=await state(original.id);
  await call(`/runtime/tasks/${original.id}/events`,registration.token,{runId:old.activeRunId,message:'Stale run must be fenced'},400);
  assert.equal((await launch('forbid').promise).status,'completed');assert.equal(await executions(),3);
  const replacement=await state(retries[0].id);assert.equal(replacement.assets.length,1);assert.equal((replacement.assets[0].metadata as any).lineage.sourceTaskId,original.id);assert.equal((await state(original.id)).status,'interrupted');
  assert.equal((await call(retryPath,owner.token,{reason:'Repeated after completion',mode:'checkpoint'})).id,replacement.id);
  // Browser cancellation kills a real child/grandchild tree and retains an uploaded partial artifact.
  browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1440,height:1100}});
  await page.addInitScript(({token,workspaceId})=>{localStorage.setItem('maxsocial.authToken',token);localStorage.setItem('maxsocial.workspaceId',workspaceId)},owner);
  await page.goto(`${web}/works?workId=${project.id}`);
  const cancellable=await createTask();const cancelling=launch('cancel');
  await expect.poll(()=>access(cancelling.startedMarker).then(()=>true).catch(()=>false),{timeout:20000}).toBe(true);
  assert.equal((await launch('forbid').promise).status, 'idle', 'a second live daemon must not execute or resume the same task');
  const active=await state(cancellable.id);const sourceBytes=await readFile(fixture);
  const partial=await call(`/runtime/tasks/${cancellable.id}/artifacts`,registration.token,{runId:active.activeRunId,clientKey:'partial-before-cancel',kind:'video',filename:'retained-preview.mp4',contentType:'video/mp4',byteSize:sourceBytes.length,metadata:{production:{recipeId:'github-trending-video',recipeVersion:'1.0.0',role:'preview',dryRun:false,sha256:createHash('sha256').update(sourceBytes).digest('hex'),...media}}});
  const put=await fetch(`${api}/runtime/tasks/${cancellable.id}/artifacts/${partial.id}/content`,{method:'PUT',headers:{authorization:`Bearer ${registration.token}`,'content-type':'application/octet-stream'},body:sourceBytes});assert.equal(put.status,200);
  const card=page.getByRole('article',{name:`任务 ${cancellable.id}`,exact:true});
  await expect(card).toBeVisible({timeout:20000});await card.getByLabel('恢复／取消说明').fill('Acceptance cancellation: stop the real process tree, retain outputs.');
  await card.getByRole('button',{name:'请求取消',exact:true}).click();
  const cancelledResult=await cancelling.promise;assert.equal(cancelledResult.status,'cancelled',JSON.stringify(cancelledResult));
  await writeFile(cancelling.releaseFlag,'release');await new Promise((resolve)=>setTimeout(resolve,400));
  assert.equal(await access(cancelling.orphanMarker).then(()=>true).catch(()=>false),false);
  const cancelled=await state(cancellable.id);assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.artifacts.length,1);
  const retained=await fetch(`${api}/workspaces/${owner.workspaceId}/agent-tasks/${cancellable.id}/artifacts/${partial.id}/content`,{headers:{authorization:`Bearer ${owner.token}`}});assert.equal(retained.status,200);assert.equal((await retained.arrayBuffer()).byteLength,sourceBytes.length);
  const repeatedCancel=await call(`/workspaces/${owner.workspaceId}/agent-tasks/${cancellable.id}/cancel`,owner.token,{confirmation:'CANCEL_AGENT_TASK',reason:'Duplicate cancellation'});assert.equal(repeatedCancel.status,'cancelled');
  await expect(card.getByText(`已取消 · ${cancellable.id}`,{exact:true})).toBeVisible({timeout:15000});
  // Timeouts also terminate descendants, not merely race a Promise and leave work behind.
  const timed=await createTask();const timeoutWorker=launch('timeout');assert.equal((await timeoutWorker.promise).status,'failed');
  const timedState=await state(timed.id);assert.equal(timedState.failureCode,'timeout');
  await writeFile(timeoutWorker.releaseFlag,'release');await new Promise((resolve)=>setTimeout(resolve,400));assert.equal(await access(timeoutWorker.orphanMarker).then(()=>true).catch(()=>false),false);
  const restarted=await call(`/workspaces/${owner.workspaceId}/agent-tasks/${timed.id}/retry`,owner.token,{reason:'Explicitly restart after a known timeout',mode:'restart'});
  assert.equal((await launch('normal').promise).status,'completed');assert.equal((await state(restarted.id)).rootTaskId,timed.id);
  // Abrupt daemon loss must leave no orphan process; an incomplete checkpoint never auto-runs.
  const crashed = await createTask(); const crashWorker = launch('crash');
  const crashedExpectation = assert.rejects(crashWorker.promise);
  await expect.poll(() => access(crashWorker.startedMarker).then(() => true).catch(() => false), { timeout: 20000 }).toBe(true);
  const daemonPid = Number(await readFile(`${crashWorker.startedMarker}.daemon`, 'utf8'));
  process.kill(daemonPid, 'SIGKILL'); await crashedExpectation;
  await new Promise((resolve) => setTimeout(resolve, 700)); await writeFile(crashWorker.releaseFlag, 'release');
  await new Promise((resolve) => setTimeout(resolve, 300)); assert.equal(await access(crashWorker.orphanMarker).then(() => true).catch(() => false), false);
  await db.agentTask.update({ where: { id: crashed.id }, data: { leaseExpiresAt: new Date(Date.now() - 1000) } });
  await call(detailPath, owner.token);
  const incomplete = await call(`/workspaces/${owner.workspaceId}/agent-tasks/${crashed.id}/retry`, owner.token, { mode: 'checkpoint', reason: 'Missing output checkpoint must fail closed.' });
  const countBeforeRestore = await executions();
  assert.equal((await launch('forbid').promise).status, 'failed'); assert.equal(await executions(), countBeforeRestore);
  const explicit = await call(`/workspaces/${owner.workspaceId}/agent-tasks/${incomplete.id}/retry`, owner.token, { mode: 'restart', reason: 'Explicit new execution after daemon loss.' });
  assert.equal((await launch('normal').promise).status, 'completed'); assert.equal((await state(explicit.id)).attempt, 3); assert.equal((await state(explicit.id)).rootTaskId, crashed.id);
  // A request-key replay on the work production endpoint returns one task even after completion.
  const startInput={workspaceId:owner.workspaceId,projectId:project.id,kind:'render',script:'Request key acceptance',settings:{compositionPath:'fixture/index.html'},output:'video',requestKey:randomUUID()};
  const starts=await Promise.all([call('/content-project-media-tasks',owner.token,startInput),call('/content-project-media-tasks',owner.token,startInput)]);assert.equal(starts[0].task.id,starts[1].task.id);
  await call(`/workspaces/${owner.workspaceId}/agent-tasks/${starts[0].task.id}/cancel`,owner.token,{confirmation:'CANCEL_AGENT_TASK',reason:'Unused request-key fixture finished.'});
  assert.equal((await call('/content-project-media-tasks',owner.token,startInput)).task.id,starts[0].task.id);
  await call('/content-project-media-tasks', owner.token, { ...startInput, settings: { compositionPath: 'different-project/index.html' } }, 409);
  // Legacy adapter retries also get one structural replacement, without invoking any adapter.
  const generated = await call('/content-projects/generate-variants', owner.token, { workspaceId: owner.workspaceId, projectId: project.id, platforms: ['youtube'] });
  for (const status of ['ready_for_review', 'approved']) await call('/content-variant-review', owner.token, { workspaceId: owner.workspaceId, variantId: generated.variants[0].id, status });
  await call(`/workspaces/${owner.workspaceId}/content-projects/${project.id}/assets/${duplicated.assets[0].id}/review`, owner.token, { status: 'approved', note: 'Controlled real media fixture only; never publish.' });
  const packet = await call('/publish-packages', owner.token, { workspaceId: owner.workspaceId, projectId: project.id, variantIds: [generated.variants[0].id] });
  assert.equal(packet.status, 'ready');
  const account = await call('/channels', owner.token, { workspaceId: owner.workspaceId, platform: 'youtube', accountName: 'LOCAL MOCK ONLY', connectionMode: 'manual', publishingMode: 'manual_package' });
  const initialJob = await call('/publish-jobs', owner.token, { workspaceId: owner.workspaceId, publishPackageId: packet.id, channelId: account.id, runImmediately: false });
  await db.publishJob.update({ where: { id: initialJob.id }, data: { status: 'failed', failureReason: 'Intentional local fixture failure; no external send.' } });
  const publishRetryPath = `/workspaces/${owner.workspaceId}/publish-jobs/${initialJob.id}/retry`;
  await call(publishRetryPath, outsider.token, { runImmediately: true }, 403);
  const publishRetries = await Promise.all([call(publishRetryPath, owner.token, { runImmediately: true }), call(publishRetryPath, owner.token, { runImmediately: true })]);
  assert.equal(publishRetries[0].id, publishRetries[1].id); assert.equal(publishRetries[0].retryOfJobId, initialJob.id); assert.equal(publishRetries[0].rootJobId, initialJob.id);
  assert.equal(publishRetries[0].provider, 'controlled_mock_provider_retry');
  assert.equal(await db.publishJob.count({ where: { retryOfJobId: initialJob.id } }), 1);
  assert.equal((await call(detailPath, owner.token)).stageChecklist.find((entry: any) => entry.key === 'release').completed, true);
  await page.screenshot({path:'/tmp/maxsocial-p05-recovery.png',fullPage:true});
  await writeFile('/tmp/maxsocial-p05-acceptance.json',JSON.stringify({projectId:project.id,duplicateTaskId:duplicate.id,recoveredTaskId:delivery.id,originalTaskId:original.id,retryTaskId:replacement.id,cancelledTaskId:cancellable.id,timedOutTaskId:timed.id,restartedTaskId:restarted.id,executionCount:await executions(),executionsByTask:Object.fromEntries((await readFile(counterFile,'utf8')).trim().split('\n').filter(Boolean).map((line)=>line.split(':')[0]).reduce((entries,id)=>entries.set(id,(entries.get(id)??0)+1),new Map<string,number>())),artifactRoot:join(root,'artifacts'),externalPublication:false},null,2));
  console.log('PASS: lost committed responses, cross-process output recovery without re-execution, expired-run fencing, idempotent retry lineage, browser cancellation + retained real MP4, timeout descendant termination and idempotent production starts. No external publishing.');
} finally {offline=false;await browser?.close();await new Promise<void>((resolve)=>proxy.close(()=>resolve()));await db.$disconnect();}
