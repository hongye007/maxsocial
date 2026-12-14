import { Body, ConflictException, Controller, Get, Headers, Inject, NotFoundException, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { extractionApprovalSchema } from '@maxsocial/shared';
import { Prisma } from '@maxsocial/db';
import { PrismaService } from '../prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { parseBody } from '../http/parse-body.js';
import { CreatorProjectService } from './creator-project.service.js';
import { extractionRuntime, queueExtraction, reusableVisualCatalog } from './reference-extraction.js';

@Controller('workspaces/:workspaceId')
export class ReferenceExtractionController {
  constructor(@Inject(AuthService) private auth: AuthService, @Inject(WorkspaceAccessService) private access: WorkspaceAccessService,
    @Inject(PrismaService) private db: PrismaService, @Inject(CreatorProjectService) private projects: CreatorProjectService) {}

  @Get('reference-extractions')
  async list(@Req() req: Request, @Param('workspaceId') w: string) {
    await this.access.requireMembership((await this.auth.requireSession(req)).userId,w);
    const rows = await this.db.referenceExtraction.findMany({where:{workspaceId:w}, orderBy:{createdAt:'desc'}, take:30,
      include:{sourceVersion:{select:{filename:true}},project:{select:{title:true}}, versions:{select:{id:true,itemId:true}}}});
    return {extractions: rows.map(row=>({id:row.id,projectId:row.projectId,status:row.status,generation:row.generation,taskId:row.taskId,createdAt:row.createdAt,sourceVersion:row.sourceVersion,project:row.project}))};
  }
  @Get('reference-extractions/:id')
  async read(@Req() req: Request, @Param('workspaceId') w: string, @Param('id') id: string) {
    await this.access.requireMembership((await this.auth.requireSession(req)).userId,w);
    const row = await this.db.referenceExtraction.findFirst({where:{id,workspaceId:w},include:{sourceVersion:{select:{filename:true}},versions:{include:{asset:true}}}});
    if (!row) throw new NotFoundException('提取记录不存在。');
    const task = row.taskId ? await this.db.agentTask.findFirst({where:{id:row.taskId,workspaceId:w},select:{id:true,status:true,leasePhase:true,
      events:{where:{metadata:{path:['kind'],equals:'reference_extraction'}},orderBy:{createdAt:'desc'},take:30,select:{message:true,metadata:true,createdAt:true}}}}) : null;
    const refs = await this.db.fileReference.findMany({where:{workspaceId:w,projectId:row.projectId,
      OR:[{versionId:row.sourceVersionId},{role:{startsWith:'reference_'+id+':'}}]},select:{id:true,fileId:true,versionId:true,role:true}});
    const interrupted=task?.status==='interrupted'&&task.leasePhase==='finalizing'&&['analyzing','producing'].includes(row.status);
    return {...row,status:interrupted?'delivery_interrupted':row.status,files:refs,task:task?{...task,events:task.events.reverse()}:null};
  }
  @Get('visual-assets')
  async catalog(@Req() req: Request, @Param('workspaceId') w: string) {
    await this.access.requireMembership((await this.auth.requireSession(req)).userId,w);
    return {assets:await reusableVisualCatalog(this.db,w)};
  }
  @Post('reference-extractions')
  async create(@Req() req: Request, @Param('workspaceId') w: string, @Headers('idempotency-key') key: string, @Body() body: unknown) {
    const user = (await this.auth.requireSession(req)).userId;
    const input = parseBody(z.object({projectId:z.string().min(1),sourceVersionId:z.string().min(1),instructions:z.string().max(4000).default('')}).strict(),body);
    return this.projects.command(user,w,'reference-extraction:create',key,input,async tx=>{
      const source = await tx.fileVersion.findFirst({where:{id:input.sourceVersionId,workspaceId:w,contentType:'video/mp4',
        byteSize:{lte:32*1024*1024},file:{state:'active'},storageObject:{state:'committed'},
        references:{some:{workspaceId:w,projectId:input.projectId,role:{in:['library_upload','library_shared']}}}}});
      if (!source) throw new NotFoundException('请先把 MP4 参考片上传到当前项目（最多 32 MiB）。');
      const installed = await extractionRuntime(tx,w);
      const row = await tx.referenceExtraction.create({data:{workspaceId:w,projectId:input.projectId,sourceVersionId:source.id,
        sourceSha256:source.sha256,skillVersionId:installed.version.id}});
      return queueExtraction(tx,w,row.id,'analyze',user,input.instructions);
    });
  }
  @Post('reference-extractions/:id/refine')
  async refine(@Req() req: Request, @Param('workspaceId') w: string, @Param('id') id: string,
    @Headers('idempotency-key') key: string, @Body() body: unknown) {
    const user = (await this.auth.requireSession(req)).userId;
    const input = parseBody(z.object({instructions:z.string().trim().min(1).max(4000),proposalDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),body);
    return this.projects.command(user,w,'reference-extraction:refine:'+id,key,input,async tx=>{
      await tx.$queryRaw`SELECT id FROM "ReferenceExtraction" WHERE id=${id} AND "workspaceId"=${w} FOR UPDATE`;
      const row=await tx.referenceExtraction.findFirst({where:{id,workspaceId:w}});
      if (!row || !['awaiting_confirmation','failed'].includes(row.status) || row.proposalDigest!==input.proposalDigest)
        throw new ConflictException('方案已更新，请刷新后修改。');
      return queueExtraction(tx,w,id,'refine',user,input.instructions);
    });
  }
  @Post('reference-extractions/:id/retry')
  async retry(@Req() req: Request, @Param('workspaceId') w: string, @Param('id') id: string,
    @Headers('idempotency-key') key: string, @Body() body: unknown) {
    const user=(await this.auth.requireSession(req)).userId;
    const input=parseBody(z.object({expectedGeneration:z.number().int().nonnegative()}).strict(),body);
    return this.projects.command(user,w,'reference-extraction:retry:'+id,key,input,async tx=>{
      await tx.$queryRaw`SELECT id FROM "ReferenceExtraction" WHERE id=${id} AND "workspaceId"=${w} FOR UPDATE`;
      const row=await tx.referenceExtraction.findFirst({where:{id,workspaceId:w,status:'failed',generation:input.expectedGeneration}});
      if(!row || row.proposal)throw new ConflictException('只有未生成方案的失败任务可以重新拆解。');
      return queueExtraction(tx,w,id,'analyze',user);
    });
  }
  @Post('reference-extractions/:id/resume')
  async resume(@Req() req: Request, @Param('workspaceId') w: string, @Param('id') id: string,
    @Headers('idempotency-key') key: string, @Body() body: unknown) {
    const user=(await this.auth.requireSession(req)).userId;
    const input=parseBody(z.object({expectedGeneration:z.number().int().nonnegative()}).strict(),body);
    return this.projects.command(user,w,'reference-extraction:resume:'+id,key,input,async tx=>{
      await tx.$queryRaw`SELECT id FROM "ReferenceExtraction" WHERE id=${id} AND "workspaceId"=${w} FOR UPDATE`;
      const row=await tx.referenceExtraction.findFirst({where:{id,workspaceId:w,generation:input.expectedGeneration},include:{project:true}});
      if(!row?.taskId || row.project.status==='archived')throw new ConflictException('提取记录已变化。');
      const previous=await tx.agentTask.findFirst({where:{id:row.taskId,workspaceId:w,projectId:row.projectId,status:'interrupted',leasePhase:'finalizing'},include:{artifacts:{select:{id:true}}}});
      if(!previous?.artifacts.length || !previous.capabilityGrantId || !previous.projectRevisionId)throw new ConflictException('没有可以恢复回收的产物，请重新拆解。');
      const grant=await tx.capabilityGrant.findFirst({where:{id:previous.capabilityGrantId,workspaceId:w,projectId:row.projectId,status:'active',expiresAt:{gt:new Date()}}});
      if(!grant)throw new ConflictException('执行授权已过期，请重新确认方案。');
      const installed=await extractionRuntime(tx,w,row.skillVersionId);
      if(grant.runtimeId!==installed.runtime.id)throw new ConflictException('请连接原执行服务以回收已保存产物。');
      const task=await tx.agentTask.create({data:{workspaceId:w,projectId:row.projectId,kind:previous.kind,input:previous.input as Prisma.InputJsonValue,
        projectRevisionId:previous.projectRevisionId,capabilityGrantId:previous.capabilityGrantId,inputDigest:previous.inputDigest,
        retryOfTaskId:previous.id,rootTaskId:previous.rootTaskId??previous.id,attempt:previous.attempt+1,retryMode:'checkpoint'}});
      await tx.referenceExtraction.update({where:{id},data:{taskId:task.id,failureReason:null}});
      await tx.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'reference_extraction.delivery_resume_requested',
        entityType:'ReferenceExtraction',entityId:id,metadata:{taskId:task.id,sourceTaskId:previous.id,executionReplayed:false}}});
      return {id,taskId:task.id};
    });
  }
  @Post('reference-extractions/:id/confirm')
  async confirm(@Req() req: Request, @Param('workspaceId') w: string, @Param('id') id: string,
    @Headers('idempotency-key') key: string, @Body() body: unknown) {
    const user = (await this.auth.requireSession(req)).userId;
    const input = parseBody(extractionApprovalSchema,body);
    return this.projects.command(user,w,'reference-extraction:confirm:'+id,key,input,async tx=>{
      await tx.$queryRaw`SELECT id FROM "ReferenceExtraction" WHERE id=${id} AND "workspaceId"=${w} FOR UPDATE`;
      const row=await tx.referenceExtraction.findFirst({where:{id,workspaceId:w}});
      const plan=row?.proposal as {items?:Array<{id:string}>}|null;
      if (!row || !['awaiting_confirmation','failed'].includes(row.status) || input.proposalDigest!==row.proposalDigest ||
        new Set(input.selectedIds).size!==input.selectedIds.length || input.selectedIds.some(id=>!plan?.items?.some(i=>i.id===id)))
        throw new ConflictException('请确认当前版本的提取项。');
      await tx.referenceExtraction.update({where:{id},data:{approvedDigest:row.proposalDigest,approvedBy:user,
        selectedIds:input.selectedIds as Prisma.InputJsonValue}});
      return queueExtraction(tx,w,id,'produce',user);
    });
  }
}
