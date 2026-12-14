import { Body, Controller, Get, Headers, Inject, Param, Post, Req, UploadedFile, UseGuards, UseInterceptors, ConflictException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { Prisma } from '@maxsocial/db';
import { z } from 'zod';
import { creatorIntakeSchema, workspaceAssistantMessageSchema, extractionApprovalSchema } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { CreatorProjectService } from './creator-project.service.js';
import { decodeUploadFilename, ProjectLibraryService, uploadFields, maxLibraryUploadBytes } from './project-library.service.js';
import { ProjectUploadGuard } from './creator-file.controller.js';
import { parseBody } from '../http/parse-body.js';
import { ensureWorkspaceConversation, requireWorkspaceConversation, workspaceSnapshot, globalInputPins, assistantRuntime } from './workspace-assistant.js';
import { approveReferenceExtraction } from './reference-extraction.js';

@Controller('workspaces/:workspaceId/workspace-assistant')
export class WorkspaceAssistantController {
  constructor(@Inject(AuthService)private auth:AuthService,@Inject(PrismaService)private db:PrismaService,
    @Inject(WorkspaceAccessService)private access:WorkspaceAccessService,@Inject(CreatorProjectService)private creator:CreatorProjectService,
    @Inject(ProjectLibraryService)private library:ProjectLibraryService){}
  private async ensure(w:string,user:string){
    await this.access.requireMembership(user,w);
    const existing=await this.db.agentConversation.findFirst({where:{workspaceId:w,agentId:'workspace-assistant',status:'active',metadata:{path:['actorUserId'],equals:user}}});
    if(existing)return existing;
    return this.db.$transaction(tx=>ensureWorkspaceConversation(tx,w,user));
  }
  @Get()
  async read(@Req()req:Request,@Param('workspaceId')w:string){
    const user=(await this.auth.requireSession(req)).userId;
    const membership=await this.access.requireMembership(user,w);
    const conversation=await this.ensure(w,user);
    const [messages,tasks,extractions]=await Promise.all([
      this.db.agentConversationMessage.findMany({where:{workspaceId:w,conversationId:conversation.id},orderBy:{createdAt:'desc'},take:120}),
      this.db.agentTask.findMany({where:{workspaceId:w,conversationId:conversation.id},orderBy:{createdAt:'desc'},take:12,
        select:{id:true,status:true,kind:true,input:true,startedAt:true,completedAt:true,failureReason:true,events:{where:{metadata:{path:['progress'],equals:true}},orderBy:{createdAt:'desc'},take:30,select:{id:true,metadata:true,createdAt:true}}}}),
      this.db.referenceExtraction.findMany({where:{workspaceId:w,conversationId:conversation.id},orderBy:{createdAt:'desc'},take:12,
        include:{sourceVersion:{select:{filename:true,fileId:true,references:{where:{workspaceId:w},select:{id:true,projectId:true}}}}}})
    ]);
    return {conversation:{id:conversation.id},messages:messages.reverse(),tasks:tasks.map(({input,...task})=>({...task,globalAgent:Boolean((input as {workspaceAssistant?:unknown}).workspaceAssistant),events:task.events.reverse()})),
      canEdit:['owner','admin','editor','operator'].includes(membership.role),
      extractions:extractions.map(row=>({...row,source:{fileId:row.sourceVersion.fileId,versionId:row.sourceVersionId,
        referenceId:row.sourceVersion.references.find(ref=>ref.projectId===row.projectId)?.id,filename:row.sourceVersion.filename}}))};
  }
  @Post('messages')
  async send(@Req()req:Request,@Param('workspaceId')w:string,@Headers('idempotency-key')key:string,@Body()body:unknown){
    const user=(await this.auth.requireSession(req)).userId,input=parseBody(workspaceAssistantMessageSchema,body);
    const conversation=await this.ensure(w,user);
    return this.creator.command(user,w,'workspace-assistant:message',key,input,async tx=>{
      await requireWorkspaceConversation(tx,w,user,conversation.id);
      if(await tx.agentTask.count({where:{workspaceId:w,conversationId:conversation.id,status:{in:['pending','running','claimed','cancel_requested']},input:{path:['workspaceAssistant'],not:Prisma.AnyNull}}}))
        throw new ConflictException('助手正在处理上一条请求，请等待本次回复。');
      const previous=await tx.agentConversationMessage.findMany({where:{workspaceId:w,conversationId:conversation.id},orderBy:{createdAt:'desc'},take:30});
      const attachments=await globalInputPins(tx,w,user,input.sourceVersionIds);
      const priorIds=previous.flatMap(message=>(message.metadata as {attachments?:Array<{versionId:string}>}|null)?.attachments?.map(pin=>pin.versionId)??[]);
      const availablePrior=await globalInputPins(tx,w,user,[...new Set(priorIds)].filter(id=>!input.sourceVersionIds.includes(id)).slice(0,6),false);
      const pins=[...attachments,...availablePrior].slice(0,6);
      const runtime=await assistantRuntime(tx,w),snapshot=await workspaceSnapshot(tx,w,conversation.id);
      const message=await tx.agentConversationMessage.create({data:{workspaceId:w,conversationId:conversation.id,clientMessageId:input.clientMessageId,
        role:'user',content:input.content,metadata:{source:'workspace-assistant',actorUserId:user,attachments}}});
      const task=await tx.agentTask.create({data:{workspaceId:w,conversationId:conversation.id,kind:'local_cli_agent',input:JSON.parse(JSON.stringify({
        targetRuntimeId:runtime.runtime.id,preferredProviderId:runtime.provider,cliModels:runtime.cliModels,
        workspaceAssistant:{conversationId:conversation.id,actorUserId:user,messageId:message.id,pins,snapshot,
          history:previous.reverse().map(m=>({role:m.role,content:m.content.slice(0,5000)}))},prompt:input.content}))}});
      await tx.agentConversationMessage.update({where:{id:message.id},data:{taskId:task.id}});
      await tx.agentConversation.update({where:{id:conversation.id},data:{updatedAt:new Date()}});
      return {messageId:message.id,taskId:task.id};
    });
  }
  @Post('uploads')
  @UseGuards(ProjectUploadGuard)
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:maxLibraryUploadBytes,files:1,fields:1,fieldSize:1024}}))
  async upload(@Req()req:Request,@Param('workspaceId')w:string,@Headers('idempotency-key')key:string,@UploadedFile()file:{originalname:string;buffer:Buffer}|undefined){
    const user=(await this.auth.requireSession(req)).userId;
    const conversation=await this.ensure(w,user);
    const created=await this.creator.intake(user,w,'workspace-assistant-files:'+conversation.id,creatorIntakeSchema.parse({sources:[],projectName:'助手文件',startConversation:false,
      briefDraft:{topic:'全局助手的工作区文件',format:'video',platforms:['youtube']}})) as {projectId:string};
    await this.db.contentProject.update({where:{id:created.projectId},data:{agentMode:'workspace_utility',
      stageMetadata:{workspaceUtility:'assistant_files',assistantConversationId:conversation.id,actorUserId:user}}});
    return this.library.upload(user,w,created.projectId,key,uploadFields.parse({filename:file?.originalname ? decodeUploadFilename(file.originalname) : 'attachment'}),file);
  }
  @Post('decisions')
  async decision(@Req()req:Request,@Param('workspaceId')w:string,@Headers('idempotency-key')key:string,@Body()body:unknown){
    const user=(await this.auth.requireSession(req)).userId;
    const input=parseBody(z.object({extractionId:z.string().min(1),approval:extractionApprovalSchema}).strict(),body);
    const conversation=await this.ensure(w,user);
    return this.creator.command(user,w,'workspace-assistant:confirm-extraction',key,input,async tx=>{
      const row=await tx.referenceExtraction.findFirst({where:{id:input.extractionId,workspaceId:w,conversationId:conversation.id}});
      if(!row)throw new ConflictException('请先在当前全局对话中查看并确认方案。');
      const result=await approveReferenceExtraction(tx,w,row.id,user,input.approval);
      await tx.agentConversationMessage.create({data:{workspaceId:w,conversationId:conversation.id,role:'user',content:`确认这 ${input.approval.selectedIds.length} 项提取方案，生成样片、对照验收并入库，不发布。`,
        metadata:{interaction:true,source:'workspace-assistant',extractionId:row.id,proposalDigest:input.approval.proposalDigest}}});
      return result;
    });
  }
}
