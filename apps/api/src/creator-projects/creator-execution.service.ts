import { retainProductionImages, type MaterialPin } from './production-materials.js';
import {ConflictException,ForbiddenException,Inject,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@maxsocial/db';
import {creatorExecutionPlanSchema,creatorGrantSchema,creatorLaunchSchema,nativeProductionInputSchema} from '@maxsocial/shared';
import type {z} from 'zod';
import {PrismaService} from '../prisma.service.js';
import {ProjectService} from '../projects/project.service.js';
import {CreatorProjectService} from './creator-project.service.js';
import {canonicalDigest} from './creator-contract.js';
import {requirePreparedProjectCheck} from '../projects/prepared-project-gate.js';
import {assessProductionRuntimes} from '../projects/production-preflight.js';
import {requireExecutionGrant} from './creator-execution-policy.js';

import {nativeProductionActive,nativeRuntimeReady,resolveNativeProduction} from './native-production.js';

type PlanInput=z.infer<typeof creatorExecutionPlanSchema>;
@Injectable()
export class CreatorExecutionService {
 constructor(@Inject(PrismaService) private readonly db:PrismaService,@Inject(CreatorProjectService) private readonly creator:CreatorProjectService,@Inject(ProjectService) private readonly projects:ProjectService){}
 async plan(userId:string,w:string,p:string,key:string,input:PlanInput){
  return this.creator.command(userId,w,`execution.plan:${p}`,key,input,async tx=>{
   const project=await tx.contentProject.findFirst({where:{id:p,workspaceId:w},include:{confirmedRevision:true}});
   if(!project||!project.confirmedRevision||project.headRevisionId!==project.confirmedRevisionId||project.confirmedRevisionId!==input.confirmedRevisionId)throw new ConflictException('Confirm the current Brief before planning production.');
   const selected=project.confirmedRevision.skillSelection as Record<string,string>|null;
   if(!selected||selected.skillVersionId!==input.skillVersionId||selected.templateVersionId!==input.templateVersionId)throw new ConflictException('MANIFEST_INVALID');
   const check=await tx.agentTask.findFirst({where:{id:input.preparedProjectHandle,workspaceId:w,projectId:p,runtimeId:input.runtimeId,kind:'prepared_project_check'}});
   if(!check)throw new NotFoundException('Prepared project handle not found.');
   const snapshot=(check.input as {managedGithubPreparation?:{revisionId:string;productionDigest:string}}).managedGithubPreparation;
   if(snapshot&&(snapshot.revisionId!==project.confirmedRevision.id||snapshot.productionDigest!==project.confirmedRevision.productionDigest))throw new ConflictException('Preparation belongs to an older Brief. Prepare the current revision.');
   const directory=(check.input as Record<string,unknown>).preparedProjectDirectory;
   if(typeof directory!=='string')throw new ConflictException('PREPARATION_REQUIRED');
   let preparation;try{preparation=await requirePreparedProjectCheck(tx,w,p,directory,check.id);}catch{throw new ConflictException('PREPARATION_REQUIRED: recheck the authorized project on its Runtime.');}
   const runtime=await tx.agentRuntime.findFirst({where:{id:input.runtimeId,workspaceId:w,status:'online'}});
   if(!runtime||!runtime.lastHeartbeatAt||Date.now()-runtime.lastHeartbeatAt.getTime()>120000||(runtime.capabilities as string[]).includes('creator_contract_v1')===false)throw new ConflictException('RUNTIME_NOT_READY');
   if(!assessProductionRuntimes([runtime],'render').ready)throw new ConflictException('RUNTIME_NOT_READY');
   const resolved={projectId:p,confirmedRevisionId:project.confirmedRevision.id,productionDigest:project.confirmedRevision.productionDigest,skillVersionId:selected.skillVersionId,templateVersionId:selected.templateVersionId,manifestDigest:selected.manifestDigest,runtimeId:runtime.id,preparationTaskId:check.id,preparationFingerprint:preparation.fingerprint,permissions:{tools:['recipe.render'],externalSend:false,paidCalls:false}};
   return {planId:key,...resolved,planDigest:canonicalDigest(resolved),ready:true,expiresAt:new Date(Date.now()+300000).toISOString()};
  });
 }
 async planNative(userId:string,w:string,p:string,key:string,revisionId:string,input:z.infer<typeof nativeProductionInputSchema>){
  const receipt=await this.creator.command(userId,w,`execution.plan:${p}`,key,{revisionId,input},async tx=>{
   const plan=await resolveNativeProduction(tx,w,p,revisionId,input);
   return {...plan,planId:key,ready:true,expiresAt:new Date(Date.now()+300000).toISOString()};
  }) as Record<string,unknown>;
  const {nativeProduction,...summary}=receipt;
  return {...summary,materialCount:(nativeProduction as {images:unknown[]}).images.length};
 }
 private async launchNative(userId:string,input:z.infer<typeof creatorLaunchSchema>,plan:Prisma.JsonObject){
  const {workspaceId,projectId,grantId,requestKey,expectedGeneration}=input;
  return this.creator.command(userId,workspaceId,`native.launch:${projectId}`,requestKey,input,async tx=>{
   const locked=await tx.contentProject.updateMany({where:{id:projectId,workspaceId,status:{not:'archived'},generation:expectedGeneration,headRevisionId:String(plan.confirmedRevisionId),confirmedRevisionId:String(plan.confirmedRevisionId)},data:{generation:{increment:1},currentStage:'preview'}});
   if(!locked.count)throw new ConflictException('The project changed. Prepare a new plan.');
   const grant=await requireExecutionGrant(tx,grantId,workspaceId,projectId);
   if(grant.subjectUserId!==userId||grant.planDigest!==input.planDigest)throw new ForbiddenException('GRANT_DENIED');
   const runtime=await tx.agentRuntime.findFirst({where:{id:grant.runtimeId,workspaceId}});
   if(!runtime||!nativeRuntimeReady(runtime))throw new ConflictException('The selected Runtime is unavailable.');
   if(await tx.agentTask.findFirst({where:{workspaceId,projectId,status:{in:nativeProductionActive}}}))throw new ConflictException('This work already has an active production task.');
   if(await tx.agentTask.findFirst({where:{workspaceId,projectId,capabilityGrantId:grantId}}))throw new ConflictException('This authorization has already been used.');
   const pins=(plan.nativeProduction as {materialPins?:MaterialPin[]}).materialPins;
   if(pins)await retainProductionImages(tx,workspaceId,projectId,pins);
   const task=await tx.agentTask.create({data:{workspaceId,projectId,kind:'render',requestKey,projectRevisionId:String(plan.confirmedRevisionId),capabilityGrantId:grantId,inputDigest:grant.planDigest,input:{source:'content-project-media-task',nativeProduction:plan.nativeProduction as Prisma.InputJsonObject}},select:{id:true,kind:true,status:true,projectRevisionId:true,inputDigest:true,capabilityGrantId:true}});
   await tx.auditEvent.create({data:{workspaceId,actorUserId:userId,action:'creator_project.native_production_started',entityType:'AgentTask',entityId:task.id,metadata:{projectId,grantId,planDigest:grant.planDigest}}});
   return {projectId,stage:'preview',task};
  });
 }
 async grant(userId:string,w:string,key:string,input:z.infer<typeof creatorGrantSchema>){
  const receipt=await this.db.commandReceipt.findFirst({where:{workspaceId:w,subjectId:userId,key:input.planId,operation:{startsWith:'execution.plan:'}}});
  const plan=receipt?.result as Record<string,unknown>|undefined;
  if(!plan||plan.planDigest!==input.planDigest||typeof plan.projectId!=='string'||Date.parse(String(plan.expiresAt))<=Date.now())throw new ConflictException('Execution plan expired or changed. Resolve it again.');
  return this.creator.command(userId,w,'capability.grant',key,input,async tx=>{
   const project=await tx.contentProject.findFirst({where:{id:String(plan.projectId),workspaceId:w}});
   if(!project||project.confirmedRevisionId!==plan.confirmedRevisionId||project.headRevisionId!==project.confirmedRevisionId)throw new ConflictException('CONTEXT_CONFLICT');
   const grant=await tx.capabilityGrant.create({data:{workspaceId:w,projectId:project.id,subjectUserId:userId,runtimeId:String(plan.runtimeId),planDigest:input.planDigest,resources:plan as Prisma.InputJsonObject,expiresAt:new Date(Date.now()+3600000)}});
   await tx.auditEvent.create({data:{workspaceId:w,actorUserId:userId,action:'creator_project.execution_authorized',entityType:'CapabilityGrant',entityId:grant.id,metadata:{projectId:project.id,planDigest:grant.planDigest,externalSend:false,paidCalls:false}}});
   return {grantId:grant.id,status:grant.status,expiresAt:grant.expiresAt.toISOString()};
  });
 }
 async revoke(userId:string,w:string,g:string,key:string){
  return this.creator.command(userId,w,`capability.revoke:${g}`,key,{grantId:g},async tx=>{
   const grant=await tx.capabilityGrant.findFirst({where:{id:g,workspaceId:w}});if(!grant)throw new NotFoundException('Grant not found.');
   const member=await tx.workspaceMember.findUniqueOrThrow({where:{workspaceId_userId:{workspaceId:w,userId}}});
   if(grant.subjectUserId!==userId&&!['owner','admin'].includes(member.role))throw new ForbiddenException();
   await tx.capabilityGrant.update({where:{id:g},data:{status:'revoked',revokedAt:new Date(),revision:{increment:1}}});
   await tx.agentTask.updateMany({where:{capabilityGrantId:g,status:'pending'},data:{status:'cancelled',completedAt:new Date(),failureCode:'grant_revoked'}});
   await tx.agentTask.updateMany({where:{capabilityGrantId:g,status:{in:['claimed','running']}},data:{status:'cancel_requested',cancelRequestedAt:new Date(),failureReason:'Execution grant revoked.'}});
   await tx.auditEvent.create({data:{workspaceId:w,actorUserId:userId,action:'creator_project.grant_revoked',entityType:'CapabilityGrant',entityId:g}});
   return {status:'revoked'};
  });
 }
 async launch(userId:string,input:z.infer<typeof creatorLaunchSchema>){
  const grant=await requireExecutionGrant(this.db,input.grantId,input.workspaceId,input.projectId);
  if(grant.subjectUserId!==userId||grant.planDigest!==input.planDigest)throw new ForbiddenException('GRANT_DENIED');
  const plan=grant.resources as Record<string,string>;
  if((grant.resources as Prisma.JsonObject).nativeProduction){
   if(input.expectedRecipe)throw new ConflictException('This grant is for native production, not the requested recipe.');
   return this.launchNative(userId,input,grant.resources as Prisma.JsonObject);
  }
  const check=await this.db.agentTask.findFirst({where:{id:plan.preparationTaskId,workspaceId:input.workspaceId,projectId:input.projectId}});if(!check)throw new NotFoundException('Prepared handle missing.');
  const directory=(check.input as Record<string,string>).preparedProjectDirectory;
  const result=await this.projects.createProjectMediaTask(userId,{workspaceId:input.workspaceId,projectId:input.projectId,requestKey:input.requestKey,kind:'render',script:'Render the confirmed pinned creator project.',output:'video',recipe:{id:'github-trending-video',version:'1.0.0',preparedProjectDirectory:directory,preflightTaskId:check.id},contractV2:{projectRevisionId:plan.confirmedRevisionId,grantId:grant.id,planDigest:grant.planDigest,expectedGeneration:input.expectedGeneration,productionDigest:plan.productionDigest}});
  const task=result.task;
  return {projectId:input.projectId,stage:result.stage,task:{id:task.id,kind:task.kind,status:task.status,projectRevisionId:task.projectRevisionId,inputDigest:task.inputDigest,capabilityGrantId:task.capabilityGrantId}};
 }
}
