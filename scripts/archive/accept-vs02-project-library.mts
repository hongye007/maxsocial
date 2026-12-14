import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const { API_URL: api, WEB_URL: web, VS02_FIXTURE_DIR: fixture, VS02_EVIDENCE_DIR: evidence } = process.env;
assert.ok(api && web && fixture && evidence);
for(const url of [api,web])assert.equal(new URL(url).hostname,'127.0.0.1');
const session=JSON.parse(await readFile(fixture+'/stage2-session.json','utf8'));
const {results}=JSON.parse(await readFile(evidence+'/result.json','utf8'));
const [source,destination]=results.map(row=>row.projectId);
const scoped='/workspaces/'+session.workspaceId;
const base=(projectId:string)=>scoped+'/content-projects/'+projectId+'/library';
const auth='Bearer '+session.token;
async function request(path:string,body?:FormData|Record<string,unknown>,status=body?201:200,key=randomUUID(),token:string|null=auth){
  const response=await fetch(api+path,{method:body?'POST':'GET',headers:{
    ...(token?{authorization:token}:{}),'Idempotency-Key':key,...(body instanceof FormData?{}:{'Content-Type':'application/json'})
  },body:body instanceof FormData?body:body?JSON.stringify(body):undefined});
  assert.equal(response.status,status,await response.clone().text());
  return response;
}
const change=(project:string,body:Record<string,unknown>,status=201)=>request(base(project)+'/actions',body,status);
const list=async(project:string)=>(await request(base(project))).json();
const suffix=randomUUID().slice(0,8), folder='验收-'+suffix;
await change(source,{action:'folder',path:folder});
await change(source,{action:'folder',path:folder+'/参考'});
await change(source,{action:'folder',path:folder+'/../逃逸'},400);
function payload(text:string,fields:Record<string,string>={}){
  const form=new FormData();
  form.set('file',new Blob([text]),'reference.txt');form.set('filename','参考资料.txt');
  for(const [name,value] of Object.entries(fields))form.set(name,value);
  return form;
}
const id=randomUUID();
const uploaded=await (await request(base(source)+'/uploads',payload('first version',{folder}),201,id)).json();
assert.deepEqual(await (await request(base(source)+'/uploads',payload('first version',{folder}),201,id)).json(),uploaded);
await request(base(source)+'/uploads',payload('different bytes',{folder}),409,id);
await request(base(source)+'/uploads',payload('unauthenticated'),401,randomUUID(),null);
await request(base(source)+'/uploads',payload('Not an image',{filename:'spoof.png'}),400);
const next=await (await request(base(source)+'/uploads',payload('second version',{fileId:uploaded.fileId,expectedHeadId:uploaded.versionId}))).json();
await request(base(source)+'/uploads',payload('stale',{fileId:uploaded.fileId,expectedHeadId:uploaded.versionId}),409);
await change(source,{action:'move',fileId:uploaded.fileId,folder:folder+'/参考'});
const versions=(await list(source)).refs.filter(ref=>ref.file.id===uploaded.fileId);
assert.equal(versions.length,2);
assert.ok(versions.every(ref=>ref.folder===folder+'/参考'&&ref.file.headVersionId===next.versionId));
await change(source,{action:'share',versionId:uploaded.versionId,destinationId:'foreign-or-missing'},404);
await change(source,{action:'share',versionId:uploaded.versionId,destinationId:destination});
const shared=(await list(destination)).refs.find(ref=>ref.version.id===uploaded.versionId);
assert.equal(shared.role,'library_shared');
assert.equal(shared.version.ordinal,1);
const content=(ref)=>scoped+'/files/'+ref.file.id+'/versions/'+ref.version.id+'/content?scopeReferenceId='+ref.id;
assert.equal(await (await request(content(shared))).text(),'first version');
await request(content(shared).replace(uploaded.versionId,next.versionId),undefined,404);
await change(destination,{action:'delete',confirmation:'DELETE_ARCHIVED_FILE',fileId:uploaded.fileId},404);
await change(source,{action:'archive',fileId:uploaded.fileId});
assert.equal(await (await request(content(shared))).text(),'first version');
await change(source,{action:'delete',confirmation:'DELETE_ARCHIVED_FILE',fileId:uploaded.fileId},409);
await change(source,{action:'restore',fileId:uploaded.fileId});
assert.equal((await list(source)).refs.find(ref=>ref.version.id===next.versionId).file.state,'active');

const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.addInitScript(s=>{
    localStorage.setItem('maxsocial.authToken',s.token);
    localStorage.setItem('maxsocial.workspaceId',s.workspaceId);
    document.cookie='maxsocial-locale=zh-CN; path=/';
  },session);
  await page.goto(web+'/projects?projectId='+source);
  await page.getByRole('button',{name:'产物与审阅',exact:true}).click();
  const library=page.getByRole('region',{name:'项目素材文件'});
  await library.getByLabel('目录',{exact:true}).selectOption(folder+'/参考');
  await library.getByRole('button',{name:'预览',exact:true}).click();
  await expect(library.getByRole('region',{name:'文件预览'})).toContainText('second version');
  await page.screenshot({path:evidence+'/project-library-version.png'});
  await page.reload();
  await page.getByRole('button',{name:'产物与审阅',exact:true}).click();
  await library.getByLabel('目录',{exact:true}).selectOption(folder+'/参考');
  await expect(library.getByLabel('文件版本')).toHaveValue(next.versionId);
}finally{await browser.close();}

await change(destination,{action:'unlink',referenceId:shared.id});
await request(content(shared),undefined,404);
await change(source,{action:'archive',fileId:uploaded.fileId});
await change(source,{action:'delete',confirmation:'DELETE_ARCHIVED_FILE',fileId:uploaded.fileId});
assert.equal((await list(source)).refs.some(ref=>ref.file.id===uploaded.fileId),false);
await request(content(versions[0]),undefined,404);
console.log('PASS multipart upload, replay and CAS, folders, exact shared read, archive/restore, protected deletion, browser preview and reload');
