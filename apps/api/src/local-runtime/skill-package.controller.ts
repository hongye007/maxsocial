import { Body, ConflictException, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '@maxsocial/db';
import { z } from 'zod';
import { skillPackageCapability } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { parseBody } from '../http/parse-body.js';
import { queueSkillPackage, resolveSkillPackage } from './skill-packages.js';

@Controller('workspaces/:workspaceId/skill-packages')
export class SkillPackageController {
  constructor(@Inject(AuthService) private auth: AuthService, @Inject(PrismaService) private db: PrismaService,
    @Inject(WorkspaceAccessService) private access: WorkspaceAccessService) {}
  @Get()
  async list(@Req() req: Request, @Param('workspaceId') w: string) {
    await this.access.requireMembership((await this.auth.requireSession(req)).userId,w);
    const [skills,tasks] = await Promise.all([
      this.db.skill.findMany({where:{workspaceId:w,source:'package_registry'},include:{versions:{orderBy:{createdAt:'desc'},take:20}}}),
      this.db.agentTask.findMany({where:{workspaceId:w,input:{path:['skillPackage'],not:Prisma.AnyNull}},orderBy:{createdAt:'desc'},take:20,
        select:{id:true,status:true,failureReason:true,input:true,events:{orderBy:{createdAt:'desc'},take:12,select:{message:true,createdAt:true,metadata:true}}}})
    ]);
    return {skills:skills.map(skill=>{const version=skill.versions.find(v=>v.id===(skill.metadata as {activeVersionId?:string}|null)?.activeVersionId)??skill.versions[0];return ({id:skill.id,name:skill.name,active:(skill.metadata as {active?:boolean}|null)?.active===true,
      version:version&&{id:version.id,manifest:version.manifest}});}),
      tasks:tasks.map(task=>({id:task.id,status:task.status,failureReason:task.failureReason?.replace(/\/(?:Users|private|var|tmp|home)\/[^\s"']+/g,'[本机路径]'),
        source:(task.input as {skillPackage:{source:unknown}}).skillPackage.source,
        events:task.events.filter(event=>(event.metadata as {progress?:boolean}|null)?.progress).map(event=>({message:event.message,createdAt:event.createdAt}))}))};
  }
  @Post('install')
  async install(@Req() req: Request, @Param('workspaceId') w: string, @Body() body: unknown) {
    const user = (await this.auth.requireSession(req)).userId;
    await this.access.requireRole(user,w,['owner','admin','operator']);
    const {url}=parseBody(z.object({url:z.string().url().max(500)}).strict(),body);
    const source=await resolveSkillPackage(url);
    const task=await this.db.$transaction(tx=>queueSkillPackage(tx,user,w,source));
    return {taskId:task.id,source};
  }
  @Post(':skillId/uninstall')
  async uninstall(@Req() req: Request,@Param('workspaceId') w:string,@Param('skillId') id:string,@Body() body:unknown) {
    const user=(await this.auth.requireSession(req)).userId;
    await this.access.requireRole(user,w,['owner','admin','operator']);
    parseBody(z.object({confirmation:z.literal('UNINSTALL_SKILL_PACKAGE')}).strict(),body);
    return this.db.$transaction(async tx=>{
      const skill=await tx.skill.findFirst({where:{id,workspaceId:w,source:'package_registry'},include:{versions:true}});
      if(!skill)throw new ConflictException('Skill 不在当前工作区。');
      await tx.workspace.update({where:{id:w},data:{updatedAt:new Date()}});
      const ids=skill.versions.map(version=>version.id);
      const installing=await tx.agentTask.count({where:{workspaceId:w,status:{in:['pending','running','claimed','cancel_requested']},input:{path:['skillPackage','source','id'],equals:skill.slug.replace(/^package-/, '')}}});
      if(installing)throw new ConflictException('这个 Skill 正在安装或更新，请任务结束后卸载。');
      const running=await tx.agentTask.count({where:{workspaceId:w,status:{in:['pending','running','claimed','cancel_requested']},OR:ids.flatMap(version=>[{input:{path:['creativeSkill','skillVersionId'],equals:version}},{input:{path:['referenceExtraction','skill','versionId'],equals:version}},{input:{path:['skillBundle','skills'],array_contains:[{installedPackage:{skillVersionId:version}}]}}])}});
      if(running)throw new ConflictException('这个 Skill 仍有制作任务执行中，请任务结束后卸载。');
      const previousUses=await tx.agentTask.count({where:{workspaceId:w,status:'completed',OR:ids.map(version=>({input:{path:['skillBundle','skills'],array_contains:[{installedPackage:{skillVersionId:version}}]}}))}});
      const projectReferences=await tx.projectRevision.count({where:{workspaceId:w,OR:ids.map(version=>({skillSelection:{path:['creativeSkill','skillVersionId'],equals:version}}))}});
      const extractionReferences=await tx.referenceExtraction.count({where:{workspaceId:w,skillVersionId:{in:ids}}});
      const references=previousUses+projectReferences+extractionReferences;
      const metadata=(skill.metadata??{}) as Prisma.JsonObject;
      await tx.skill.update({where:{id},data:{metadata:{...metadata,active:false,uninstalledAt:new Date().toISOString(),retainedForProjects:references>0}}});
      await tx.virtualTeamRoleSkill.deleteMany({where:{skillId:id}});
      const runtime=await tx.agentRuntime.findFirst({where:{id:String(metadata.runtimeId),workspaceId:w,status:'online',disabledAt:null}});
      let cleanupTaskId:string|null=null;
      if(!references&&runtime&&Array.isArray(runtime.capabilities)&&runtime.capabilities.includes(skillPackageCapability)){
        const task=await tx.agentTask.create({data:{workspaceId:w,kind:'local_cli_agent',input:{targetRuntimeId:runtime.id,
          skillPackage:{action:'uninstall',sources:skill.versions.map(version=>(version.manifest as {source:Prisma.JsonValue}).source) as Prisma.InputJsonArray}}}});
        cleanupTaskId=task.id;
      }
      await tx.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'skill_package.uninstalled',entityType:'Skill',entityId:id,
        metadata:{versionIds:ids,bindingsDisabled:true,retainedForProjects:references>0,cleanupTaskId}}});
      return {active:false,retainedForProjects:references>0,cleanupTaskId};
    });
  }
}
