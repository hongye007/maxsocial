import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import { workspaceAssistantCapability, skillPackageManifestSchema, type WorkspaceAssistantTool } from '@maxsocial/shared';
import { readDefaultCli, readCliModels } from '../local-runtime/default-cli.js';
import { runtimeCanClaimPreferredProvider } from '../local-runtime/local-runtime.service.js';
import { resolveSkillPackage, queueSkillPackage } from '../local-runtime/skill-packages.js';
import { extractionRuntime, queueExtraction } from './reference-extraction.js';

export const globalAssistantId='workspace-assistant';
const asJson=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export async function ensureWorkspaceConversation(db:Prisma.TransactionClient,w:string,user:string){
  const existing=await db.agentConversation.findFirst({where:{workspaceId:w,agentId:globalAssistantId,status:'active',metadata:{path:['actorUserId'],equals:user}}});
  if(existing)return existing;
  await db.workspace.update({where:{id:w},data:{updatedAt:new Date()}});
  const recheck=await db.agentConversation.findFirst({where:{workspaceId:w,agentId:globalAssistantId,status:'active',metadata:{path:['actorUserId'],equals:user}}});
  return recheck??db.agentConversation.create({data:{workspaceId:w,agentId:globalAssistantId,title:'全局助手',metadata:{source:globalAssistantId,actorUserId:user}}});
}
export async function requireWorkspaceConversation(db:Pick<Prisma.TransactionClient,'agentConversation'>,w:string,user:string,id:string){
  const conversation=await db.agentConversation.findFirst({where:{id,workspaceId:w,projectId:null,agentId:globalAssistantId,status:'active',metadata:{path:['actorUserId'],equals:user}}});
  if(!conversation)throw new ForbiddenException('全局对话不属于当前用户和工作区。');
  return conversation;
}
export async function assistantRuntime(db:Prisma.TransactionClient,w:string){
  const provider=await readDefaultCli(db,w);
  const runtimes=await db.agentRuntime.findMany({where:{workspaceId:w,status:'online',disabledAt:null,lastHeartbeatAt:{gt:new Date(Date.now()-90000)}}});
  const runtime=runtimes.find(item=>Array.isArray(item.capabilities)&&item.capabilities.includes(workspaceAssistantCapability)&&runtimeCanClaimPreferredProvider(item,provider));
  if(!runtime||!provider)throw new ConflictException('请连接支持全局助手的 Runtime，并选择可用的 Codex 或 Claude CLI。');
  return {runtime,provider,cliModels:await readCliModels(db,w)};
}
export async function workspaceSnapshot(db:Prisma.TransactionClient,w:string,conversationId:string){
  const [projects,channels,tasks,packages,extractions]=await Promise.all([
    db.contentProject.groupBy({by:['status'],where:{workspaceId:w,OR:[{agentMode:null},{agentMode:{not:'workspace_utility'}}]},_count:{_all:true}}),
    db.channel.count({where:{workspaceId:w}}),db.agentTask.groupBy({by:['status'],where:{workspaceId:w},_count:{_all:true}}),
    db.skill.findMany({where:{workspaceId:w,source:'package_registry'},include:{versions:{orderBy:{createdAt:'desc'},take:10}}}),
    db.referenceExtraction.findMany({where:{workspaceId:w,OR:[{conversationId:null},{conversationId}]},orderBy:{createdAt:'desc'},take:8,
      select:{id:true,status:true,conversationId:true,sourceVersionId:true,proposalDigest:true,proposal:true,sourceVersion:{select:{filename:true}}}})
  ]);
  return {projects,channels,tasks,settings:{defaultCli:await readDefaultCli(db,w)},
    skills:packages.flatMap(skill=>{const meta=skill.metadata as {active?:boolean;activeVersionId?:string}|null;
      const version=skill.versions.find(v=>v.id===meta?.activeVersionId);const manifest=skillPackageManifestSchema.safeParse(version?.manifest);
      return meta?.active&&version&&manifest.success?[{versionId:version.id,source:manifest.data.source,name:skill.name,
        description:skill.description,capabilities:manifest.data.analysis.capabilities}]:[];}),extractions};
}
export async function globalInputPins(db:Prisma.TransactionClient,w:string,user:string,versionIds:string[],strict=true){
  const versions=await db.fileVersion.findMany({where:{workspaceId:w,id:{in:versionIds},file:{state:'active',originProject:{workspaceId:w,agentMode:'workspace_utility',
    stageMetadata:{path:['actorUserId'],equals:user}}},storageObject:{state:'committed'},byteSize:{lte:32*1024*1024}},select:{id:true,fileId:true,filename:true,contentType:true,byteSize:true,sha256:true}});
  if(strict&&versions.length!==new Set(versionIds).size)throw new ForbiddenException('附件不属于当前全局对话用户。');
  return versions.map(v=>({versionId:v.id,fileId:v.fileId,filename:v.filename,contentType:v.contentType,byteSize:v.byteSize,sha256:v.sha256}));
}

export async function runWorkspaceAssistantTool(tx:Prisma.TransactionClient,w:string,user:string,conversationId:string,
  taskId:string,tool:WorkspaceAssistantTool,preparedSource?:Awaited<ReturnType<typeof resolveSkillPackage>>){
  await requireWorkspaceConversation(tx,w,user,conversationId);
  if(tool.type==='inspect_workspace')return workspaceSnapshot(tx,w,conversationId);
  if(tool.type==='read_skill'){
    const version=await tx.skillVersion.findFirst({where:{id:tool.skillVersionId,workspaceId:w,skill:{source:'package_registry'}},include:{skill:true}});
    const manifest=skillPackageManifestSchema.safeParse(version?.manifest);
    if(!version||!manifest.success||(version.skill.metadata as {active?:boolean}|null)?.active!==true)throw new NotFoundException('Skill 版本不可用。');
    return {skill:{versionId:version.id,source:manifest.data.source,entrySha256:manifest.data.entrySha256}};
  }
  if(tool.type==='install_skill'){
    if(!preparedSource)throw new ConflictException('尚未解析 Skill 的锁定版本。');
    const child=await queueSkillPackage(tx,user,w,preparedSource);
    await tx.agentTask.update({where:{id:child.id},data:{conversationId,input:asJson({...child.input as object,
      workspaceAssistantOperation:{kind:'install_skill',parentTaskId:taskId,actorUserId:user}})}});
    return {queued:true,taskId:child.id,source:preparedSource};
  }
  if(tool.type==='extract_reference'){
    const parent=await tx.agentTask.findFirstOrThrow({where:{id:taskId,workspaceId:w,conversationId}});
    const pins=(parent.input as {workspaceAssistant:{pins:Array<{versionId:string}>}}).workspaceAssistant.pins;
    if(!pins.some(pin=>pin.versionId===tool.sourceVersionId))throw new ForbiddenException('视频未附在这次全局请求中。');
    const source=await tx.fileVersion.findFirst({where:{id:tool.sourceVersionId,workspaceId:w,contentType:'video/mp4',storageObject:{state:'committed'},file:{state:'active'}},include:{file:true}});
    if(!source)throw new NotFoundException('请在对话中上传 MP4 参考视频。');
    const skill=await extractionRuntime(tx,w);
    const row=await tx.referenceExtraction.create({data:{workspaceId:w,projectId:source.file.originProjectId,sourceVersionId:source.id,
      sourceSha256:source.sha256,skillVersionId:skill.version.id,conversationId}});
    return {...await queueExtraction(tx,w,row.id,'analyze',user,tool.instructions),queued:true};
  }
  if(tool.type==='adopt_extraction'||tool.type==='refine_extraction'){
    const row=await tx.referenceExtraction.findFirst({where:{id:tool.extractionId,workspaceId:w,OR:[{conversationId:null},{conversationId}]},include:{project:{include:{headRevision:true}}}});
    if(!row)throw new NotFoundException('当前对话不能使用这个提取记录。');
    if(tool.type==='refine_extraction'){
      if(row.conversationId!==conversationId||row.proposalDigest!==tool.proposalDigest)throw new ConflictException('提取方案已变化。');
      return {...await queueExtraction(tx,w,row.id,'refine',user,tool.instructions),queued:true};
    }
    await tx.referenceExtraction.update({where:{id:row.id},data:{conversationId}});
    const brief=row.project.headRevision?.brief as {topic?:string}|undefined;
    if(row.project.title==='参考视频拆解'&&brief?.topic==='提取参考视频的可复用风格、模板和动效'){
      await tx.contentProject.update({where:{id:row.projectId},data:{agentMode:'workspace_utility',stageMetadata:asJson({...(row.project.stageMetadata as object??{}),workspaceUtility:'reference_extraction',assistantConversationId:conversationId,actorUserId:user})}});
    }
    if(row.proposal&&!await tx.agentConversationMessage.findFirst({where:{workspaceId:w,conversationId,metadata:{path:['referenceExtraction','proposalDigest'],equals:row.proposalDigest??'__none'}}})){
      await tx.agentConversationMessage.create({data:{workspaceId:w,conversationId,role:'assistant',content:(row.proposal as {summary:string}).summary,
        metadata:asJson({source:'reference_extraction',referenceExtraction:{id:row.id,proposalDigest:row.proposalDigest,proposal:row.proposal}})}});
    }
    return {adopted:true,extractionId:row.id,status:row.status,proposalDigest:row.proposalDigest,proposal:row.proposal};
  }
  throw new ConflictException('此工具由受控 Runtime 执行。');
}

export async function finishWorkspaceOperation(tx:Prisma.TransactionClient,task:{id:string;workspaceId:string;conversationId:string|null;input:Prisma.JsonValue},status:string,result:unknown){
  const operation=(task.input as {workspaceAssistantOperation?:{kind:string}}).workspaceAssistantOperation;
  if(!operation||!task.conversationId)return;
  if(await tx.agentConversationMessage.findFirst({where:{workspaceId:task.workspaceId,conversationId:task.conversationId,taskId:task.id,role:'assistant'}}))return;
  const manifest=skillPackageManifestSchema.safeParse((result as {manifest?:unknown}|null)?.manifest);
  const content=status==='completed'&&manifest.success?`已安装 ${manifest.data.analysis.name}。${manifest.data.analysis.description} 已注册 ${manifest.data.analysis.capabilities.length} 项能力，锁定版本 ${manifest.data.source.commit.slice(0,8)}。`
    :'这次 Skill 安装未完成，执行记录已保存。可以继续告诉我需要处理的问题。';
  await tx.agentConversationMessage.create({data:{workspaceId:task.workspaceId,conversationId:task.conversationId,taskId:task.id,role:'assistant',content,
    metadata:asJson({source:globalAssistantId,operation,status,...(manifest.success?{skill:{name:manifest.data.analysis.name,capabilities:manifest.data.analysis.capabilities,source:manifest.data.source}}:{})})}});
  // Release the single Runtime worker while installation runs, then let the Agent
  // decide how to continue the original request using the registered capabilities.
  const parentId=(operation as {parentTaskId?:string}).parentTaskId;
  const parent=parentId?await tx.agentTask.findFirst({where:{id:parentId,workspaceId:task.workspaceId,conversationId:task.conversationId}}):null;
  const scope=(parent?.input as {workspaceAssistant?:{actorUserId:string;continuationDepth?:number}}|null)?.workspaceAssistant;
  if(!parent||!scope||(scope.continuationDepth??0)>=1)return;
  const member=await tx.workspaceMember.findFirst({where:{workspaceId:task.workspaceId,userId:scope.actorUserId,role:{in:['owner','admin','operator']}}});
  if(!member)return;
  const history=await tx.agentConversationMessage.findMany({where:{workspaceId:task.workspaceId,conversationId:task.conversationId},orderBy:{createdAt:'desc'},take:30});
  await tx.agentTask.create({data:{workspaceId:task.workspaceId,conversationId:task.conversationId,kind:'local_cli_agent',input:asJson({
    ...parent.input as object,workspaceAssistant:{...scope,continuationDepth:1,snapshot:await workspaceSnapshot(tx,task.workspaceId,task.conversationId),
      history:history.reverse().map(message=>({role:message.role,content:message.content.slice(0,5000)})),
      observation:{operation:operation.kind,status,summary:content,...(manifest.success?{manifest:manifest.data}:{})}}
  })}});
}
