import { BadGatewayException, BadRequestException, ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {z} from 'zod';
import { copilotResultSchema, recommendVoiceProfile, type VoiceProfileHint } from '@maxsocial/shared';
import type { PrismaService } from '../prisma.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { listElevenLabsVoices, resolveElevenLabsVoice, synthesizeNarration } from '../system-settings/elevenlabs-voice.js';
import type { CreatorProjectService } from './creator-project.service.js';

type Voice = Awaited<ReturnType<typeof listElevenLabsVoices>>['voices'][number];
type Choice = {versionId:string;fileId:string;referenceId:string;voiceId:string;voiceName:string;filename:string};
export type DraftAuditions = {draftTaskId:string;revisionId:string;attemptId:string;status:'pending'|'ready'|'failed';
  text:string;choices:Choice[];selectedVersionId?:string;retainedVoice?:{id:string;name:string;sourceTaskId:string}|null;error?:string;failurePhase?:'catalog'|'speech'|'storage'};

export function retainedVoiceFromAudit(sourceTaskId:string,metadata:unknown) {
  const parsed=z.object({provider:z.literal('elevenlabs'),voiceId:z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    voiceName:z.string().min(1).max(160)}).safeParse(metadata);
  if(!parsed.success)throw new ConflictException('原制作音色记录不可用。');
  return {id:parsed.data.voiceId,name:parsed.data.voiceName,sourceTaskId};
}

export async function retainPreviousVoice(creator:CreatorProjectService,user:string,w:string,p:string,draftTaskId:string,key:string) {
  return creator.command(user,w,'draft.voice_retain:'+p,key,{draftTaskId},async tx=>{
    await tx.contentProject.updateMany({where:{id:p,workspaceId:w,status:{not:'archived'}},data:{updatedAt:new Date()}});
    const project=await tx.contentProject.findFirst({where:{id:p,workspaceId:w,status:{not:'archived'}},select:{headRevisionId:true,stageMetadata:true}});
    const draft=await tx.agentTask.findFirst({where:{id:draftTaskId,workspaceId:w,projectId:p,kind:'project_copilot',status:'completed'}});
    const result=copilotResultSchema.safeParse(draft?.result);
    if(!project?.headRevisionId||!draft||!result.success||!result.data.videoDraft||
      (draft.input as {baseRevisionId?:string}).baseRevisionId!==project.headRevisionId)throw new ConflictException('请使用最新口播草稿选择音色。');
    const metadata=(project.stageMetadata??{}) as {draftVoiceAuditions?:DraftAuditions};
    if(metadata.draftVoiceAuditions?.status==='pending'||await tx.agentTask.count({where:{workspaceId:w,projectId:p,status:{in:['pending','claimed','running','cancel_requested']}}}))throw new ConflictException('请等待当前任务完成。');
    const tasks=await tx.agentTask.findMany({where:{workspaceId:w,projectId:p,kind:'render',status:'completed'},select:{id:true},orderBy:{createdAt:'desc'},take:50});
    const audit=await tx.auditEvent.findFirst({where:{workspaceId:w,action:'creator_project.remotion_narration',entityType:'AgentTask',entityId:{in:tasks.map(task=>task.id)}},orderBy:{createdAt:'desc'}});
    if(!audit?.entityId)throw new ConflictException('本项目没有可复用的原音色记录。');
    const voice=retainedVoiceFromAudit(audit.entityId,audit.metadata);
    const state:DraftAuditions={draftTaskId,revisionId:project.headRevisionId,attemptId:randomUUID(),status:'ready',
      text:Array.from(result.data.videoDraft.narration[0]).slice(0,100).join(''),choices:[],retainedVoice:voice};
    await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,narrationVoice:voice,draftVoiceAuditions:state}}});
    await tx.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'creator_project.voice_retained',entityType:'ContentProject',entityId:p,metadata:{draftTaskId,...voice}}});
    return state;
  });
}

export function auditionFailureMessage(phase:'catalog'|'speech'|'storage',error:unknown) {
  const timedOut=error instanceof Error&&/abort|timeout/i.test(error.name+' '+error.message);
  if(timedOut&&phase==='catalog')return 'ElevenLabs 音色目录暂时无响应，尚未合成试听。口播和样式已保留，可稍后重试。';
  if(timedOut&&phase==='speech')return 'ElevenLabs 试听合成响应超时。已生成的试听会保留，请先检查结果再重试。';
  if(error instanceof Error&&/elevenlabs_missing_permissions/.test(error.message))return '配音密钥缺少读取音色的权限，请在配音设置中检查权限。';
  if(error instanceof Error&&/elevenlabs_invalid_api_key|http_401/.test(error.message))return 'ElevenLabs 未接受当前配音密钥，请在配音设置中检查。';
  return (phase==='catalog'?'读取候选音色':phase==='speech'?'合成短试听':'保存试听')+'未完成，口播和样式已保留。';
}

export function pickClearVoices(voices: Voice[], currentId?: string, profile?: VoiceProfileHint) {
  const text=(voice:Voice)=>[voice.name,voice.description,...Object.values(voice.labels)].join(' ');
  const softVoice=/\b(?:whisper(?:ing)?|soft|breathy|sleep|gentle|soothing|sweet)\b|柔软|轻柔|气声/i;
  const casualVoice=/\b(?:casual|chatty|friendly|playful|cute|girl|child)\b|闲聊|甜美|可爱/i;
  const authoritativeVoice=/\b(?:deep|authoritative|news|documentary|broadcast|serious|cinematic|mature|confident|resonant)\b|沉稳|磁性|新闻|纪录|解说|播音|大气/i;
  const warmStoryVoice=/\b(?:warm|story|narrative|calm|expressive|editorial|documentary)\b|温润|叙事|故事|娓娓道来/i;
  const crispPresenterVoice=/\b(?:crisp|energetic|clear|professional|present|modern|bright|upbeat)\b|清晰|干练|现代|发布|活力/i;
  const profileBonus=(voice:Voice)=>{
    const blob=text(voice);
    if(profile==='cinematic-authoritative') return (authoritativeVoice.test(blob)?10:0)-(casualVoice.test(blob)?6:0);
    if(profile==='warm-storyteller') return (warmStoryVoice.test(blob)?8:0);
    if(profile==='crisp-presenter') return (crispPresenterVoice.test(blob)?8:0);
    return 0;
  };
  const score=(voice:Voice)=> (voice.languages.includes('zh')?20:0)
    + (/chinese|mandarin|普通话|中文/i.test(text(voice))?20:0)
    + (/confident|clear|energetic|professional|present|informative|narrat|有力|清晰|解说/i.test(text(voice))?6:0)
    + profileBonus(voice)
    - (softVoice.test(text(voice))?12:0);
  const candidates=voices.filter(voice=>voice.id!==currentId
    &&(voice.languages.includes('zh')||/chinese|mandarin|普通话|中文/i.test(text(voice)))
    &&!softVoice.test(text(voice)))
    .sort((a,b)=>score(b)-score(a));
  const male=candidates.find(voice=>/^(male|男性|男)$/i.test(voice.labels.gender??''));
  const female=candidates.find(voice=>/^(female|女性|女)$/i.test(voice.labels.gender??''));
  if(profile==='cinematic-authoritative'&&male&&female)return [male,female];
  return male&&female?[male,female]:candidates.slice(0,2);
}

export async function readDraftAuditions(db:PrismaService,w:string,p:string) {
  const project=await db.contentProject.findFirst({where:{id:p,workspaceId:w,status:{not:'archived'}},select:{stageMetadata:true}});
  if(!project)throw new NotFoundException('项目不可用。');
  return (project.stageMetadata as {draftVoiceAuditions?:DraftAuditions}|null)?.draftVoiceAuditions??null;
}

export async function createDraftAuditions(db:PrismaService,creator:CreatorProjectService,user:string,w:string,p:string,draftTaskId:string,key:string) {
  const attemptId=randomUUID();
  const reserved=await creator.command(user,w,'draft.voice_auditions:'+p,key,{draftTaskId},async tx=>{
    await tx.contentProject.updateMany({where:{id:p,workspaceId:w,status:{not:'archived'}},data:{updatedAt:new Date()}});
    const project=await tx.contentProject.findFirst({where:{id:p,workspaceId:w,status:{not:'archived'}},select:{headRevisionId:true,stageMetadata:true}});
    const draft=await tx.agentTask.findFirst({where:{id:draftTaskId,workspaceId:w,projectId:p,kind:'project_copilot',status:'completed'}});
    const result=copilotResultSchema.safeParse(draft?.result);
    if(!project?.headRevisionId||!draft||!result.success||!result.data.videoDraft||
      (draft.input as {baseRevisionId?:string}).baseRevisionId!==project.headRevisionId)throw new ConflictException('请使用最新口播草稿试听。');
    const previous=(project.stageMetadata as {draftVoiceAuditions?:DraftAuditions}|null)?.draftVoiceAuditions;
    if(previous?.status==='pending')throw new ConflictException('音色试听正在生成，请稍后查看。');
    if(await tx.agentTask.count({where:{workspaceId:w,projectId:p,status:{in:['pending','claimed','running','cancel_requested']}}}))throw new ConflictException('请等待当前任务完成。');
    const text=Array.from(result.data.videoDraft.narration[0]).slice(0,100).join('');
    const state:DraftAuditions={attemptId,draftTaskId,revisionId:project.headRevisionId,status:'pending',text,choices:[]};
    await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...(project.stageMetadata as object),draftVoiceAuditions:state}}});
    return state;
  }) as DraftAuditions;
  if(reserved.attemptId!==attemptId)return readDraftAuditions(db,w,p);
  let phase:'catalog'|'speech'|'storage'='catalog';
  try {
    const config=await resolveElevenLabsVoice(db,w);
    if(!config)throw new BadRequestException('默认配音服务不可用。');
    const draftTask=await db.agentTask.findFirst({where:{id:draftTaskId,workspaceId:w,projectId:p},select:{result:true}});
    const draftParsed=copilotResultSchema.safeParse(draftTask?.result);
    const voiceProfile=recommendVoiceProfile({
      themeId:draftParsed.success?draftParsed.data.videoDraft?.creativeSkill?.themeId:undefined,
      styleName:draftParsed.success?(draftParsed.data.videoDraft?.creativeSkill?.style.name??draftParsed.data.videoDraft?.title):undefined
    });
    const available=await listElevenLabsVoices(config.credential());
    const candidates=pickClearVoices(available.voices,config.defaultVoice?.id,voiceProfile);
    if(candidates.length<2)throw new BadRequestException('当前账号不足两种合适的清晰中文音色，请先在配音设置中添加候选。');
    const choices:Choice[]=[];
    for(const candidate of candidates){
      phase='speech';
      const generated=await synthesizeNarration({...config,defaultVoice:{id:candidate.id,name:candidate.name}},reserved.text,'zh','preview');
      phase='storage';
      const storageKey=randomUUID(),path=managedArtifactPath(w,storageKey),sha256=createHash('sha256').update(generated.bytes).digest('hex');
      await mkdir(dirname(path),{recursive:true});await writeFile(path,generated.bytes,{flag:'wx',mode:0o600});
      const choice=await db.$transaction(async tx=>{
        await tx.contentProject.updateMany({where:{id:p,workspaceId:w,headRevisionId:reserved.revisionId},data:{updatedAt:new Date()}});
        const project=await tx.contentProject.findFirst({where:{id:p,workspaceId:w,headRevisionId:reserved.revisionId},select:{stageMetadata:true}});
        const active=(project?.stageMetadata as {draftVoiceAuditions?:DraftAuditions}|null)?.draftVoiceAuditions;
        if(active?.attemptId!==attemptId)throw new ConflictException('口播或试听请求已变化。');
        const filename='音色试听-'+(choices.length+1)+'.mp3';
        const file=await tx.file.create({data:{workspaceId:w,originProjectId:p,outputRole:'library_'+storageKey,kind:'audio',defaultName:filename}});
        const object=await tx.storageObject.create({data:{workspaceId:w,backend:'creator_upload',key:storageKey,sha256,byteSize:generated.bytes.length}});
        const version=await tx.fileVersion.create({data:{workspaceId:w,fileId:file.id,ordinal:1,storageObjectId:object.id,
          projectRevisionId:reserved.revisionId,filename,contentType:'audio/mpeg',byteSize:generated.bytes.length,sha256,
          media:{},productionDigest:createHash('sha256').update(JSON.stringify({draftTaskId,text:reserved.text,voiceId:candidate.id})).digest('hex'),
          provenance:{kind:'narration_audition',sourceDraftTaskId:draftTaskId,sourceTextSha256:createHash('sha256').update(reserved.text).digest('hex'),...generated.provenance}}});
        await tx.file.update({where:{id:file.id},data:{headVersionId:version.id}});
        const ref=await tx.fileReference.create({data:{workspaceId:w,projectId:p,fileId:file.id,versionId:version.id,role:'library_upload',ownerKey:'project:'+p}});
        const item={versionId:version.id,fileId:file.id,referenceId:ref.id,voiceId:candidate.id,voiceName:candidate.name,filename};
        await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...(project!.stageMetadata as object),draftVoiceAuditions:{...active,choices:[...choices,item]}}}});
        await tx.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'creator_project.voice_audition',entityType:'FileVersion',entityId:version.id,
          metadata:{projectId:p,draftTaskId,...generated.provenance}}});
        return item;
      });
      choices.push(choice);
    }
    await db.$transaction(async tx=>{
      await tx.contentProject.updateMany({where:{id:p,workspaceId:w},data:{updatedAt:new Date()}});
      const project=await tx.contentProject.findFirstOrThrow({where:{id:p,workspaceId:w},select:{stageMetadata:true}});
      const active=(project.stageMetadata as {draftVoiceAuditions?:DraftAuditions}).draftVoiceAuditions;
      if(active?.attemptId===attemptId)await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...(project.stageMetadata as object),draftVoiceAuditions:{...active,status:'ready'}}}});
    });
    return readDraftAuditions(db,w,p);
  } catch(error) {
    const code=error instanceof Error&&/^[a-z0-9_]{1,80}$/i.test(error.message)?error.message:error instanceof Error?error.name:'unknown';
    const detail=error instanceof Error?error.message.slice(0,300):String(error).slice(0,300);
    await db.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'creator_project.voice_audition_failed',entityType:'ContentProject',entityId:p,
      metadata:{attemptId,draftTaskId,phase,code,detail}}});
    const message=error instanceof BadRequestException?error.message:auditionFailureMessage(phase,error);
    await db.$transaction(async tx=>{
      await tx.contentProject.updateMany({where:{id:p,workspaceId:w},data:{updatedAt:new Date()}});
      const project=await tx.contentProject.findFirstOrThrow({where:{id:p,workspaceId:w},select:{stageMetadata:true}});
      const active=(project.stageMetadata as {draftVoiceAuditions?:DraftAuditions}).draftVoiceAuditions;
      if(active?.attemptId===attemptId)await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...(project.stageMetadata as object),draftVoiceAuditions:{...active,status:'failed',error:message,failurePhase:phase}}}});
    });
    if(error instanceof HttpException)throw error;
    throw new BadGatewayException(message);
  }
}

export async function selectDraftVoice(creator:CreatorProjectService,user:string,w:string,p:string,versionId:string,key:string) {
  return creator.command(user,w,'draft.voice_select:'+p,key,{versionId},async tx=>{
    await tx.contentProject.updateMany({where:{id:p,workspaceId:w,status:{not:'archived'}},data:{updatedAt:new Date()}});
    const project=await tx.contentProject.findFirst({where:{id:p,workspaceId:w,status:{not:'archived'}},select:{stageMetadata:true,headRevisionId:true}});
    const meta=project?.stageMetadata as {draftVoiceAuditions?:DraftAuditions};
    const state=meta?.draftVoiceAuditions,choice=state?.choices.find(item=>item.versionId===versionId);
    if(!choice||state?.revisionId!==project?.headRevisionId)throw new ConflictException('请选择当前口播的试听版本。');
    const reference=await tx.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId,
      role:'library_upload',file:{originProjectId:p,state:'active'},version:{contentType:'audio/mpeg',storageObject:{state:'committed'}}},select:{fileId:true}});
    if(!reference)throw new NotFoundException('试听文件已不可用。');
    await tx.fileReference.upsert({where:{projectId_versionId_role:{projectId:p,versionId,role:'library_voice_selection'}},
      create:{workspaceId:w,projectId:p,fileId:reference.fileId,versionId,role:'library_voice_selection',ownerKey:'project:'+p,mode:'pinned'},update:{}});
    const voice={id:choice.voiceId,name:choice.voiceName,sourceVersionId:versionId};
    await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...meta,narrationVoice:voice,draftVoiceAuditions:{...state,retainedVoice:null,selectedVersionId:versionId}}}});
    await tx.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'creator_project.voice_selected',entityType:'FileVersion',entityId:versionId,metadata:{projectId:p,voice}}});
    return voice;
  });
}
