import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { runRuntimeTick } from '../../apps/runtime-cli/src/runtime-runner.js';
import { RuntimeClient } from '../../apps/runtime-cli/src/runtime-client.js';

const { API_URL: api, WEB_URL: web, VS02_FIXTURE_DIR: fixture, VS02_EVIDENCE_DIR: evidence } = process.env;
assert.ok(api && web && fixture && evidence, 'API_URL, WEB_URL, VS02_FIXTURE_DIR and VS02_EVIDENCE_DIR are required.');
for (const url of [api, web]) assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname), 'Local acceptance only.');
const session = JSON.parse(await readFile(join(fixture, 'stage2-session.json'), 'utf8'));
const runtime = JSON.parse(await readFile(join(fixture, 'stage3-runtime.json'), 'utf8'));
const config = { ...runtime.config, apiUrl: api };
const workspace = '/workspaces/' + session.workspaceId;
const call = async (path: string, body?: unknown, status = body ? 201 : 200, key = randomUUID()) => {
  const response = await fetch(api + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data;
};
await mkdir(evidence, { recursive: true });
const materials = ['red', 'green', 'blue', 'yellow'].map((color, index) => ({
  name: 'material-' + (index + 1) + '.png', mimeType: 'image/png',
  buffer: execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',index===0?'testsrc2=s=1280x720,noise=alls=18:allf=u':'color='+color+':s=320x400','-frames:v','1','-threads','1','-f','image2pipe','-c:v','png','-'], {maxBuffer: 8 * 1024 * 1024})
}));
assert.ok(materials[0].buffer.length>112500,'Test must exercise in-browser compression.');
const client = new RuntimeClient(api);
await client.heartbeat(config.runtimeToken, ['render','task_lease_v1','creator_contract_v1','creator_media_v1'], runtime.providers);
process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = join(evidence, 'runtime');
const useLibrary=process.env.VS02_LIBRARY_MATERIALS==='1';
const createLibraryProject=()=>call(workspace+'/content-project-intakes',{
  sources:[],briefDraft:{topic:'Material library acceptance source',creationPreset:'free-image-v1',format:'image',platforms:['youtube']}
});
const librarySource=useLibrary?await createLibraryProject():null;
async function upload(projectPath:string, material:typeof materials[number], replacement?:{fileId:string;versionId:string}){
  const form=new FormData();
  form.append('file',new Blob([new Uint8Array(material.buffer)],{type:material.mimeType}),material.name);
  if(replacement){form.append('fileId',replacement.fileId);form.append('expectedHeadId',replacement.versionId);}
  const response=await fetch(api+projectPath+'/library/uploads',{method:'POST',headers:{
    authorization:'Bearer '+session.token,'Idempotency-Key':randomUUID()},body:form});
  assert.equal(response.status,201,await response.clone().text());
  return response.json();
}
const sourcePath=librarySource?workspace+'/content-projects/'+librarySource.projectId:'';
const original=librarySource?await upload(sourcePath,materials[0]):null;
if(original)await upload(sourcePath,materials[1],original);
const browser = await chromium.launch();
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.addInitScript(s => {
    localStorage.setItem('maxsocial.authToken', s.token);
    localStorage.setItem('maxsocial.workspaceId', s.workspaceId);
    document.cookie = 'maxsocial-locale=zh-CN; path=/';
  }, session);
  for (const [preset, format, count] of [
    ['kvs-single-image-v1','image',1], ['kvs-carousel-v1','carousel',4],
    ['free-image-v1','image',1], ['free-video-v1','video',2]
  ] as const) {
    const source = session.inspirationIds[0];
    const intake = await call(workspace+'/content-project-intakes', {
      sources: preset.startsWith('free-') ? [] : [{kind:'inspiration',inspirationItemId:source}],
      briefDraft: { topic:'VS02 production acceptance '+preset, objective:'Validate local output', audience:'Internal reviewers',
        coreArgument:'Source images become versioned media', creationPreset:preset, format, platforms:['youtube'] }
    });
    const projectPath = workspace+'/content-projects/'+intake.projectId;
    const {project} = await call(projectPath+'/context');
    await call(projectPath+'/revisions/'+intake.revisionId+'/confirm', {
      expectedGeneration:project.generation, expectedDigest:project.headRevision.contentDigest, reason:'Confirm internal smoke brief'
    });
    await call(projectPath+'/native-production-plans',{
      revisionId:intake.revisionId,materials:{images:['bm90LWltYWdl'],copy:'Invalid material test'}
    },400);
    const selectedVersions=[];
    if(original){
      const selection={imageVersionIds:[original.versionId],copy:'Internal shared input test'};
      if(format==='image')await call(projectPath+'/native-production-plans',{revisionId:intake.revisionId,materials:selection},409);
      const share=()=>call(sourcePath+'/library/actions',{action:'share',versionId:original.versionId,destinationId:intake.projectId});
      const unlink=async()=>{
        const listing=await call(projectPath+'/library');
        const ref=listing.refs.find(ref=>ref.version.id===original.versionId);
        assert.ok(ref);
        await call(projectPath+'/library/actions',{action:'unlink',referenceId:ref.id});
      };
      await share();
      if(format==='image'){
        const plan=await call(projectPath+'/native-production-plans',{revisionId:intake.revisionId,materials:selection});
        const grant=await call(workspace+'/capability-grants',{planId:plan.planId,planDigest:plan.planDigest,explicitConfirmation:true});
        await unlink();
        const {project}=await call(projectPath+'/context');
        await call('/content-project-media-tasks',{workspaceId:session.workspaceId,projectId:intake.projectId,contractVersion:'ms20-domain.v1',
          grantId:grant.grantId,planDigest:plan.planDigest,expectedGeneration:project.generation,requestKey:randomUUID()},409);
        await share();
      }
      selectedVersions.push(original);
      if(format!=='video')for(const material of materials.slice(1,count))selectedVersions.push(await upload(projectPath,material));
    }
    await page.goto(web+'/projects?projectId='+intake.projectId);
    if(useLibrary&&format==='video'){
      await page.getByRole('button',{name:'产物与审阅',exact:true}).click();
      const library=page.getByRole('region',{name:'项目素材文件'});
      await library.getByLabel('选择文件（最大 32 MiB）').setInputFiles(materials[1]);
      const uploading=page.waitForResponse(r=>r.url().endsWith('/library/uploads')&&r.request().method()==='POST');
      await library.getByRole('button',{name:'上传文件',exact:true}).click();
      const response=await uploading;
      assert.equal(response.status(),201);
      selectedVersions.push(await response.json());
    }
    await page.getByRole('button',{name:'展开操作面板',exact:true}).click();
    const production=page.getByRole('region',{name:'可信配方生产'});
    if(useLibrary){
      for(const version of selectedVersions){
        await production.getByLabel('项目图片版本',{exact:true}).selectOption(version.versionId);
        await production.getByRole('button',{name:'加入生产素材',exact:true}).click();
      }
    }else await production.getByLabel('生产素材（PNG 或 JPEG）').setInputFiles(materials.slice(0,count));
    await production.getByLabel('成品配文或脚本').fill('Internal acceptance output');
    await production.getByRole('button',{name:'检查生产计划',exact:true}).click();
    await production.getByRole('button',{name:'确认本次内部渲染授权',exact:true}).click();
    const launched=page.waitForResponse(r=>r.url()===api+'/content-project-media-tasks'&&r.request().method()==='POST');
    await production.getByRole('button',{name:'启动真实内部生产',exact:true}).click();
    const response=await launched;
    const result=await response.json();
    assert.equal(response.status(),201,JSON.stringify(result));
    const request=await response.request().postDataJSON();
    const launchReplay=await call('/content-project-media-tasks',request);
    assert.equal(launchReplay.task.id,result.task.id);
    const tick=await runRuntimeTick(config,{providerManifest:runtime.providers});
    assert.equal(tick.status,'completed',JSON.stringify(tick));
    assert.equal(tick.taskId,result.task.id);

    const context=await call(projectPath+'/context');
    assert.equal(context.tasks[0].runs.length,1);
    assert.equal(context.files.length,format==='video'?5:count+3);
    for (const file of context.files) {
      assert.equal(file.version.taskId,result.task.id);
      assert.equal(file.version.provenance.creationPreset,preset);
      assert.equal(file.version.projectRevisionId,intake.revisionId);
      if(useLibrary)assert.deepEqual(file.version.provenance.materialPins.map(pin=>[pin.fileVersionId,pin.sha256]),
        selectedVersions.map(version=>[version.versionId,version.sha256]));
      const path=workspace+'/files/'+file.fileId+'/versions/'+file.version.id+'/content?scopeReferenceId='+file.referenceId;
      const download=await fetch(api+path,{headers:{authorization:'Bearer '+session.token}});
      assert.equal(download.status,200);
      assert.equal(createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex'),file.version.sha256);
    }
    await page.reload();
    await page.getByRole('button',{name:'产物与审阅',exact:true}).click();
    const final=page.getByRole('article',{name:format==='video'?'final_video':'image_1',exact:true});
    await final.getByRole('button',{name:'预览此版本',exact:true}).click();
    if(format==='video'){
      const media=page.getByLabel('项目成片预览',{exact:true});
      await expect.poll(()=>media.evaluate((video:HTMLVideoElement)=>video.readyState)).toBeGreaterThan(0);
      await media.evaluate((video:HTMLVideoElement)=>video.play());
      await expect.poll(()=>media.evaluate((video:HTMLVideoElement)=>video.currentTime)).toBeGreaterThan(0);
    } else {
      const media=page.getByRole('region',{name:'文件版本预览'}).getByRole('img');
      await expect(media).toBeVisible();
      const url=await media.getAttribute('src');
      assert.equal(await page.evaluate(async url => {
        const bitmap=await createImageBitmap(await (await fetch(url!)).blob());
        return bitmap.width+'x'+bitmap.height;
      },url),'1080x1350');
    }
    await page.getByRole('region',{name:'文件版本预览'}).scrollIntoViewIfNeeded();
    await page.screenshot({path:join(evidence,preset+'.png')});
    results.push({preset,projectId:intake.projectId,taskId:result.task.id,files:context.files.map((f:{role:string})=>f.role)});
    console.log('PASS '+preset);
  }
  if(original){
    await call(sourcePath+'/library/actions',{action:'archive',fileId:original.fileId});
    for(const result of results){
      const projectPath=workspace+'/content-projects/'+result.projectId;
      const listing=await call(projectPath+'/library');
      const ref=listing.refs.find(ref=>ref.version.id===original.versionId);
      await call(projectPath+'/library/actions',{action:'unlink',referenceId:ref.id});
    }
    await call(sourcePath+'/library/actions',{action:'delete',confirmation:'DELETE_ARCHIVED_FILE',fileId:original.fileId},409);
  }
  await writeFile(join(evidence,'result.json'), JSON.stringify({ results, externalPublishing:false },null,2));
} finally { await browser.close(); }
