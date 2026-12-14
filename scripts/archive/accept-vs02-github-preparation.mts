import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { runRuntimeTick } from '../../apps/runtime-cli/src/runtime-runner.js';
import { RuntimeClient } from '../../apps/runtime-cli/src/runtime-client.js';

const { API_URL: api, WEB_URL: web, VS02_FIXTURE_DIR: fixture, VS02_EVIDENCE_DIR: evidence }=process.env;
assert.ok(api&&web&&fixture&&evidence);
for(const url of [api,web])assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
const session=JSON.parse(await readFile(join(fixture,'stage2-session.json'),'utf8'));
const runtime=JSON.parse(await readFile(join(fixture,'stage3-runtime.json'),'utf8'));
const config={...runtime.config,apiUrl:api};
await mkdir(evidence,{recursive:true});
process.env.MAXSOCIAL_RUNTIME_ARTIFACTS=join(evidence,'runtime');
process.env.npm_config_offline='true';
const template=process.env.VS02_GITHUB_INPUT_DIR??join(process.env.MAXSOCIAL_KVS_SKILL_DIR??join(homedir(),'.codex','skills','kvs-videocontent-maker'),'assets','video-template-v2');
// Use actual source images and archived source metadata. No prepared project or task result is supplied.
const archive=JSON.parse(await readFile(join(template,'episode.json'),'utf8'));
const client=new RuntimeClient(api);
await client.heartbeat(config.runtimeToken,['render','task_lease_v1','creator_contract_v1','github_v2_prepare_v1','prepared_project_check','recipe_github_trending_v1'],runtime.providers);
const browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.addInitScript(s=>{localStorage.setItem('maxsocial.authToken',s.token);localStorage.setItem('maxsocial.workspaceId',s.workspaceId);document.cookie='maxsocial-locale=zh-CN; path=/';},session);
 await page.goto(web+'/projects?new=1');
 await expect(page.getByLabel('创作模板')).toHaveValue('kvs-video-v2');
 await page.getByLabel('创作主题',{exact:true}).fill('开源工具观察 · VS02 本地验收');
 await page.getByLabel('创作目标',{exact:true}).fill('介绍五个开源项目');
 await page.getByLabel('目标受众',{exact:true}).fill('独立开发者');
 await page.getByLabel('核心观点',{exact:true}).fill('核对项目资料和展示素材');
 await page.getByRole('button',{name:'创建作品',exact:true}).click();
 await expect(page).toHaveURL(/projectId=/);
 await page.getByRole('button',{name:'确认当前 Brief',exact:true}).click();
 await expect(page.getByRole('button',{name:'确认当前 Brief',exact:true})).toBeDisabled();
 const projectId=new URL(page.url()).searchParams.get('projectId');
 const scope='/workspaces/'+session.workspaceId;
 const headers={authorization:'Bearer '+session.token};
 const useLibrary=process.env.VS02_LIBRARY_MATERIALS==='1';
 async function post(path:string,body:FormData|Record<string,unknown>){
  const response=await fetch(api+scope+path,{method:'POST',headers:{...headers,'Idempotency-Key':randomUUID(),...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body instanceof FormData?body:JSON.stringify(body)});
  assert.equal(response.status,201,await response.clone().text());
  return response.json();
 }
 const librarySource=useLibrary?await post('/content-project-intakes',{sources:[],briefDraft:{topic:'GitHub V2 shared source acceptance',creationPreset:'free-image-v1',format:'image',platforms:['youtube']}}):null;
 const context=async()=>{const r=await fetch(api+scope+'/content-projects/'+projectId+'/context',{headers});assert.equal(r.status,200);return r.json();};
 const libraryVersions=[];
 if(useLibrary){
  for(const [index,item] of archive.projects.slice(0,2).entries()){
   const ownerId=index===0?librarySource.projectId:projectId;
   const form=new FormData(), filename=join(template,item.media[0].path);
   form.set('file',new Blob([new Uint8Array(await readFile(filename))]),filename.split('/').at(-1)!);
   const upload=await post('/content-projects/'+ownerId+'/library/uploads',form);
   if(index===0)await post('/content-projects/'+ownerId+'/library/actions',{action:'share',versionId:upload.versionId,destinationId:projectId});
   libraryVersions.push(upload.versionId);
  }
  await page.reload();
 }
 await page.getByRole('button',{name:'展开操作面板',exact:true}).click();
 const prepare=page.getByRole('button',{name:'确认素材并准备工程',exact:true});
 await expect(prepare).toBeDisabled();
 await expect(page.getByLabel('待补齐材料')).toContainText('条目 5');
 await page.getByLabel('开场口播',{exact:true}).fill('这一期，我们一起观察五个不同方向的开源项目。');
 const narration=[
  ['编码助手需要一个专注的编辑环境。','工作台集中展示项目文件。','具体能力可以核对项目仓库。'],
  ['代码图谱有助于理解项目结构。','关系图可以显示模块之间的连接。','使用前请查看图谱工具的说明。'],
  ['界面审查可以从一致性开始。','展示页提供了项目的设计思路。','评估网页时注意内容和布局。'],
  ['本地助手工作台可以管理多个任务。','官方展示图给出了管理入口。','运行之前请核对权限配置。'],
  ['空间感知也可以探索无线信号。','项目展示图呈现了检测结果。','实验条件决定结果的适用范围。']
 ];
 for(const [index,item] of archive.projects.slice(0,5).entries()){
  const n=index+1;
  await page.getByText('条目 '+n,{exact:true}).click();
  await page.getByLabel(`条目 ${n} 仓库`,{exact:true}).fill(item.repo);
  await page.getByLabel(`条目 ${n} Star 数`,{exact:true}).fill(String(item.stars));
  await page.getByLabel(`条目 ${n} 简介`,{exact:true}).fill(item.tagline_zh);
  await page.getByLabel(`条目 ${n} 素材来源链接`,{exact:true}).fill(item.media[0].source_url);
  if(libraryVersions[index]){
    await page.getByLabel(`条目 ${n} 图片版本`).selectOption(libraryVersions[index]);
  }else{
    const uploaded=page.waitForResponse(r=>r.url().endsWith('/github-materials')&&r.request().method()==='POST');
    await page.getByLabel(`条目 ${n} 上传图片`,{exact:true}).setInputFiles(join(template,item.media[0].path));
    assert.equal((await uploaded).status(),201);
  }
  await expect(page.getByLabel(`条目 ${n} 图片版本`)).not.toHaveValue('');
  for(let i=0;i<3;i++)await page.getByLabel(`条目 ${n} 口播 ${i+1}`,{exact:true}).fill(narration[index][i]);
 }
 for(const [i,line] of ['这些项目覆盖了不同的开发场景。','你最想深入了解哪一个项目？','请以仓库中的原始资料为准。'].entries())await page.getByLabel(`收尾口播 ${i+1}`,{exact:true}).fill(line);
 const preparing=page.waitForResponse(r=>r.url().endsWith('/github-preparations')&&r.request().method()==='POST');
 await prepare.click();
 const prepared=await preparing;
 const queued=await prepared.json();
 assert.equal(prepared.status(),201,JSON.stringify(queued));
 console.log('Running real preparation with five versioned uploads');
 const prep=await runRuntimeTick(config,{providerManifest:runtime.providers,executionTimeoutMs:600000});
 assert.equal(prep.status,'completed',JSON.stringify(prep));assert.equal(prep.taskId,queued.taskId);
 const ready=await context();
 assert.equal(ready.githubPreparation.ready,true,JSON.stringify(ready.githubPreparation));
 assert.equal(ready.files.filter(f=>f.role==='github_material').length,5-libraryVersions.length);
 await page.reload();
 await page.getByRole('button',{name:'展开操作面板',exact:true}).click();
 await page.getByRole('button',{name:'检查生产计划',exact:true}).click();
 await page.getByRole('button',{name:'确认本次内部渲染授权',exact:true}).click();
 const launching=page.waitForResponse(r=>r.url().endsWith('/content-project-media-tasks')&&r.request().method()==='POST');
 await page.getByRole('button',{name:'启动真实内部生产',exact:true}).click();
 const launched=await launching;
 const production=await launched.json();
 assert.equal(launched.status(),201,JSON.stringify(production));
 console.log('Running real HyperFrames V2 renderer');
 const tick=await runRuntimeTick(config,{providerManifest:runtime.providers,executionTimeoutMs:1800000});
 assert.equal(tick.status,'completed',JSON.stringify(tick));assert.equal(tick.taskId,production.task.id);
 const result=await context();
 assert.equal(result.tasks[0].runs.length,1);
 const final=result.files.find(f=>f.role==='final_video');assert.ok(final);
 assert.equal(final.version.projectRevisionId,ready.project.confirmedRevisionId);
 const response=await fetch(api+scope+'/files/'+final.fileId+'/versions/'+final.version.id+'/content?scopeReferenceId='+final.referenceId,{headers});
 assert.equal(response.status,200);assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),final.version.sha256);
 await page.reload();
 await page.getByRole('button',{name:'产物与审阅',exact:true}).click();
 await page.getByRole('article',{name:'final_video',exact:true}).getByRole('button',{name:'预览此版本',exact:true}).click();
 const video=page.getByLabel('项目成片预览',{exact:true});
 await expect.poll(()=>video.evaluate((element:HTMLVideoElement)=>element.readyState)).toBeGreaterThan(0);
 await video.evaluate((element:HTMLVideoElement)=>element.play());
 await expect.poll(()=>video.evaluate((element:HTMLVideoElement)=>element.currentTime)).toBeGreaterThan(0);
 await page.screenshot({path:join(evidence,'github-v2-final.png')});
 await writeFile(join(evidence,'result.json'),JSON.stringify({projectId,preparationId:queued.taskId,snapshotDigest:queued.snapshotDigest,taskId:production.task.id,finalVersionId:final.version.id,sha256:final.version.sha256,externalPublishing:false},null,2));
 console.log('PASS empty project to real V2 final video');
} finally {await browser.close();}
