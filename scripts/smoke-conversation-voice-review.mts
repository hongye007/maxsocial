import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '../packages/db/dist/index.js';

// Isolated fixture workspaces; no provider call or external publishing is performed.
const api = process.env.API_URL ?? 'http://127.0.0.1:4000';
const db = new PrismaClient();
const temp = await mkdtemp(join(tmpdir(),'maxsocial-review-'));
const stamp = randomUUID();
async function call(path:string, token:string|undefined, body?:unknown, status=body===undefined?200:201, method=body===undefined?'GET':'POST', key=randomUUID()) {
  const response=await fetch(api+path,{method,headers:{'content-type':'application/json','idempotency-key':key,...(token?{authorization:'Bearer '+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
  const data=await response.json();
  assert.equal(response.status,status,`${path}: ${JSON.stringify(data)}`);
  return data;
}
async function upload(path:string,token:string,bytes:Buffer,filename:string) {
  const form=new FormData(); form.set('file',new Blob([new Uint8Array(bytes)]),filename); form.set('filename',filename);
  const response=await fetch(api+path,{method:'POST',headers:{authorization:'Bearer '+token,'idempotency-key':randomUUID()},body:form});
  const data=await response.json(); assert.equal(response.status,201,JSON.stringify(data)); return data;
}
try {
  const email=`review-${stamp}@example.com`, password=randomUUID();
  const owner=await call('/auth/register',undefined,{name:'Review smoke',email,password,workspaceName:'Isolated voice review smoke'});
  const outsider=await call('/auth/register',undefined,{name:'Outside smoke',email:`outside-${stamp}@example.com`,password:randomUUID(),workspaceName:'Isolated import smoke'});
  const w=owner.workspaceId, token=owner.token;
  const intake=await call(`/workspaces/${w}/content-project-intakes`,token,{sources:[],startConversation:true,
    briefDraft:{topic:'配音审核验收',objective:'验证版本审核',audience:'测试',coreArgument:'反馈使旧版失效',platforms:['youtube'],format:'video'}});
  const p=intake.projectId, root=`/workspaces/${w}/content-projects/${p}`;
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=black:s=240x426:r=10','-t','1','-c:v','libx264','-pix_fmt','yuv420p',join(temp,'sample.mp4')]);
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a','libmp3lame',join(temp,'fixture.mp3')]);
  const videoBytes=await readFile(join(temp,'sample.mp4'));
  const video=await upload(root+'/library/uploads',token,videoBytes,'sample.mp4');
  const audio=await upload(root+'/library/uploads',token,await readFile(join(temp,'fixture.mp3')),'fixture.mp3');
  const project=await db.contentProject.findUniqueOrThrow({where:{id:p}});
  const metadata=project.stageMetadata as {primaryConversationId:string};
  // Upload response exposes the FileVersion as version.id.
  const sampleVersionId=video.versionId??video.version?.id;
  const voiceVersionId=audio.versionId??audio.version?.id;
  assert.ok(sampleVersionId&&voiceVersionId,JSON.stringify({video,audio}));
  await call(root+'/library/actions',token,{action:'conversation_video',versionId:sampleVersionId,visible:true});
  const req=await db.agentConversationMessage.create({data:{workspaceId:w,conversationId:metadata.primaryConversationId,role:'user',content:'Test fixture narration request',metadata:{actorUserId:owner.userId}}});
  const voice=await db.agentConversationMessage.create({data:{workspaceId:w,conversationId:metadata.primaryConversationId,role:'assistant',content:'Synthetic audio fixture',
    metadata:{automated:true,replyToMessageId:req.id,voicePreview:{fileId:audio.fileId,referenceId:audio.referenceId,versionId:voiceVersionId,filename:'fixture.mp3',sampleVersionId,sampleFilename:'sample.mp4',voiceName:'Test fixture',model:'fixture',importKind:'narration_full',voiceSettings:{stability:.5,similarity_boost:.5}}}}});
  const states=async()=> (await call(root+'/messages',token)).messages.find((message:{id:string})=>message.id===voice.id).voicePreview;
  assert.equal((await states()).canApprove,true);
  await call(root+'/messages',token,{content:'这段配音使用了什么音色？',respond:false,clientMessageId:randomUUID()});
  assert.equal((await states()).reviewStatus,'pending');
  assert.equal((await states()).canApprove,true);
  const approve=root+`/voice-previews/${voiceVersionId}/approve`, body={confirmation:'APPROVE_VOICE_PREVIEW'};
  await call(approve,outsider.token,body,403);
  const key=randomUUID(); await call(approve,token,body,201,'POST',key); await call(approve,token,body,201,'POST',key);
  assert.equal((await states()).reviewStatus,'approved');
  await call(root+'/messages',token,{content:'好的，继续推进吧',respond:false,clientMessageId:randomUUID()});
  assert.equal((await states()).reviewStatus,'approved');
  assert.equal(await db.auditEvent.count({where:{workspaceId:w,action:'creator_project.voice_approved',entityId:voiceVersionId}}),1);
  await call(root+'/messages',token,{content:'语速慢一些',respond:false,clientMessageId:randomUUID(),voiceReviewVersionId:voiceVersionId});
  assert.equal((await states()).canApprove,false); assert.equal((await states()).reviewStatus,'changes_requested');
  await call(approve,token,body,409);
  await db.workspaceMember.create({data:{workspaceId:w,userId:outsider.userId,role:'viewer'}});
  await call(approve,outsider.token,body,403);

  const replacement=await upload(root+'/library/uploads',token,await readFile(join(temp,'fixture.mp3')),'fixture-v2.mp3');
  const replacementVersionId=replacement.versionId??replacement.version?.id;
  const nextRequest=await db.agentConversationMessage.create({data:{workspaceId:w,conversationId:metadata.primaryConversationId,role:'user',content:'Generate replacement fixture',metadata:{actorUserId:owner.userId}}});
  const nextVoice=await db.agentConversationMessage.create({data:{workspaceId:w,conversationId:metadata.primaryConversationId,role:'assistant',content:'Replacement synthetic audio fixture',
    metadata:{...(voice.metadata as object),replyToMessageId:nextRequest.id,voicePreview:{...(voice.metadata as {voicePreview:object}).voicePreview,
      fileId:replacement.fileId,referenceId:replacement.referenceId,versionId:replacementVersionId,filename:'fixture-v2.mp3'}}}});
  const nextState=async(viewToken=token)=>(await call(root+'/messages',viewToken)).messages.find((message:{id:string})=>message.id===nextVoice.id).voicePreview;
  assert.equal((await nextState()).canApprove,true);
  assert.equal((await nextState(outsider.token)).canApprove,false);
  assert.equal((await states()).reviewStatus,'superseded');
  await call(root+'/library/actions',token,{action:'archive',fileId:video.fileId});
  assert.equal((await nextState()).canApprove,false);
  await call(root+`/voice-previews/${replacementVersionId}/approve`,token,body,409);
  await call(root+'/library/actions',token,{action:'restore',fileId:video.fileId});
  await call(root+`/voice-previews/${replacementVersionId}/approve`,token,body);
  assert.equal((await nextState()).reviewStatus,'approved');

  const channel=await call('/channels',token,{workspaceId:w,platform:'x',accountName:'Fixture X'});
  const external=`/workspaces/${w}/external-publish-draft`;
  const asset=await upload(external+'/assets',token,videoBytes,'import.mp4');
  const draft={title:'Import smoke',body:'Frozen publishing copy',hashtags:'test',assetIds:[asset.id],targets:{x:{channelId:channel.id,visibility:'private',madeForKids:''}}};
  await call(external,token,{revision:0,draft},200,'PUT');
  assert.equal((await call(external,token)).record.media[0].sha256,asset.sha256);
  const confirm={revision:1,confirmation:'CONFIRM_EXTERNAL_PUBLISH'};
  const [first,second]=await Promise.all([call(external+'/confirm',token,confirm),call(external+'/confirm',token,confirm)]);
  assert.equal(first.id,second.id); assert.equal(first.jobs.length,1); assert.equal(first.jobs[0].status,'scheduled');
  assert.equal(first.packageItems[0].media[0].id,asset.id);
  await call(external,token,{revision:1,draft:{...draft,body:'A newer draft'}},200,'PUT');
  assert.equal((await call(external+'/confirm',token,confirm)).id,first.id);
  assert.equal((await call(`/workspaces/${w}/external-publish-packages`,token))[0].packageItems[0].body,'Frozen publishing copy\n\n#test');
  await call(`/workspaces/${outsider.workspaceId}/external-publish-draft`,outsider.token,{revision:0,draft},400,'PUT');
  const assetResponse=await fetch(api+`/workspaces/${outsider.workspaceId}/external-publish-assets/${asset.id}`,{headers:{authorization:'Bearer '+outsider.token}});
  assert.equal(assetResponse.status,404);
  if(process.env.MAXSOCIAL_SMOKE_SESSION_FILE) await writeFile(process.env.MAXSOCIAL_SMOKE_SESSION_FILE,JSON.stringify({...owner,email,password,projectId:p}),{mode:0o600});
  console.log(JSON.stringify({status:'passed',projectId:p,packageId:first.id,checks:['version approval persisted','idempotent approval and one audit','feedback disables approval and server rejects stale version','replacement audio can be approved','archived source blocks approval','workspace and viewer rejection','real MP4 upload and draft restoration','concurrent confirmation returns one package and one task','frozen copy survives draft edits','cross-workspace asset rejection'],externalPublishing:false,paidCalls:0}));
} finally { await db.$disconnect(); await rm(temp,{recursive:true,force:true}); }
