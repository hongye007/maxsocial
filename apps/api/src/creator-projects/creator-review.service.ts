import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {BadRequestException,ConflictException,Inject,Injectable,NotFoundException,Optional,ServiceUnavailableException,HttpException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {creatorReviewSchema} from '@maxsocial/shared';
import type {z} from 'zod';
import {PrismaService} from '../prisma.service.js';
import {WorkspaceAccessService} from '../workspaces/workspace-access.service.js';
import {managedArtifactPath} from '../projects/managed-artifacts.js';
import {CreatorProjectService} from './creator-project.service.js';
import {creatorViewDigest,fileDependencyDigest} from './creator-files.js';
import {RetrospectiveService} from '../retrospective/retrospective.service.js';
import {finalizeWork,unfinalizeWorkIfMaster} from '../projects/work-finalization.js';
@Injectable()
export class CreatorReviewService {
 constructor(@Inject(PrismaService)private readonly db:PrismaService,@Inject(WorkspaceAccessService)private readonly access:WorkspaceAccessService,@Inject(CreatorProjectService)private readonly creator:CreatorProjectService,@Optional()@Inject(RetrospectiveService)private readonly retrospective?:RetrospectiveService){}
 async thumbnail(userId:string,w:string,f:string,v:string,refId:string){
  const {version,path}=await this.resolveContent(userId,w,f,v,refId);
  if(!['image/png','image/jpeg','video/mp4'].includes(version.contentType))throw new NotFoundException('Thumbnail unavailable.');
  const frame=await promisify(execFile)('ffmpeg',[
   '-nostdin','-loglevel','error','-protocol_whitelist','file,pipe',
   '-f',version.contentType==='video/mp4'?'mov':'image2',
   '-i',path,'-map','0:v:0','-vf','scale=320:320:force_original_aspect_ratio=decrease',
   '-frames:v','1','-threads','1','-f','image2pipe','-c:v','mjpeg','pipe:1'
  ],{encoding:'buffer',timeout:8000,maxBuffer:256*1024}).catch(()=>null);
  if(!frame?.stdout.length)throw new NotFoundException('Thumbnail unavailable.');
  return frame.stdout;
 }
 private async resolveContent(userId:string,w:string,f:string,v:string,refId:string){
  await this.access.requireMembership(userId,w);
  if(!refId)throw new NotFoundException('A scoped file reference is required.');
  const ref=await this.db.fileReference.findFirst({where:{id:refId,workspaceId:w,fileId:f,versionId:v,NOT:[{role:{startsWith:'library_detached:'}},{role:'library_production_pin'}],file:{state:{not:'deleted'}}},include:{version:{include:{storageObject:true}}}});
  if(!ref)throw new NotFoundException('File version reference unavailable.');
  const version=ref.version,object=version.storageObject;
  if(object.state!=='committed'||!['managed_artifact','creator_upload'].includes(object.backend))throw new ServiceUnavailableException('STORAGE_UNAVAILABLE');
  const path=managedArtifactPath(w,object.key);const info=await stat(path).catch(()=>null);
  if(!info||info.size!==version.byteSize)throw new ServiceUnavailableException('INTEGRITY_ERROR');
  return {version,path};
 }
 async content(userId:string,w:string,f:string,v:string,refId:string,range?:string){
  const {version,path}=await this.resolveContent(userId,w,f,v,refId);
  let start=0,end=version.byteSize-1;
  if(range){const m=/^bytes=(\d+)-(\d*)$/.exec(range);if(!m)throw new HttpException('RANGE_INVALID',416);start=Number(m[1]);end=m[2]?Number(m[2]):end;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||start>=version.byteSize)throw new HttpException('RANGE_INVALID',416);end=Math.min(end,version.byteSize-1);}
  return {version,path,stream:createReadStream(path,{start,end}),start,end,partial:!!range};
 }
 async review(userId:string,w:string,p:string,key:string,input:z.infer<typeof creatorReviewSchema>){
  await this.access.requireRole(userId,w,['owner','admin','editor','operator']);
  const ref=await this.db.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId:input.id},include:{version:{include:{storageObject:true}},file:true}});
  if(!ref)throw new NotFoundException('File version not found.');
  if(ref.role!=='final_video')throw new BadRequestException('Only the final media version is subject to this production review.');
  const version=ref.version;
  if(version.storageObject.state!=='committed')throw new ConflictException('INTEGRITY_ERROR');
  const hash=createHash('sha256');let size=0;
  for await(const chunk of createReadStream(managedArtifactPath(w,version.storageObject.key))){hash.update(chunk);size+=chunk.length;}
  if(size!==version.byteSize||hash.digest('hex')!==version.sha256)throw new ConflictException('INTEGRITY_ERROR');
   const result = await this.creator.command(userId,w,`review.file:${p}:${version.id}`,key,input,async tx=>{
   const lock=await tx.contentProject.updateMany({where:{id:p,workspaceId:w,generation:input.expectedGeneration,status:{not:'archived'}},data:{updatedAt:new Date()}});if(!lock.count)throw new ConflictException('CONTEXT_CONFLICT');
   const project=await tx.contentProject.findUniqueOrThrow({where:{id:p}});
   if(await creatorViewDigest(tx,project)!==input.expectedContextDigest)throw new ConflictException('APPROVAL_STALE');
   const currentObject=await tx.storageObject.findUniqueOrThrow({where:{id:version.storageObjectId}});if(currentObject.state!=='committed')throw new ConflictException('INTEGRITY_ERROR');
   const currentFile=await tx.file.findUniqueOrThrow({where:{id:ref.fileId}});
   const latest=await tx.agentTask.findFirst({where:{projectId:p,workspaceId:w,kind:{in:['render','voiceover','media_pipeline']}},orderBy:[{createdAt:'desc'},{id:'desc'}]});
   const revision=project.confirmedRevisionId?await tx.projectRevision.findUnique({where:{id:project.confirmedRevisionId}}):null;
   const provenance=version.provenance as {kind?:string;importKind?:string;operatorImportTaskId?:string;origin?:string}|null;
   const isToolLibraryFinal=provenance?.origin==='tool_library';
   const producingTaskId=version.taskId??(provenance?.kind==='user_upload'&&provenance.importKind==='operator_final_import'?provenance.operatorImportTaskId:null);
   const latestInput=latest?.input as {source?:string;projectRevisionId?:string}|undefined;
   const latestRevisionId=latest?.projectRevisionId??(latestInput?.source==='operator_final_import'?latestInput.projectRevisionId:null);
   const digest=fileDependencyDigest(version,ref.role);
   if(input.contentDigest!==version.sha256||input.dependencyDigest!==digest)throw new ConflictException('APPROVAL_STALE');
   const validFinal=isToolLibraryFinal
     ? currentFile.headVersionId===version.id&&version.projectRevisionId===project.confirmedRevisionId&&project.headRevisionId===project.confirmedRevisionId&&revision?.productionDigest===version.productionDigest
     : currentFile.headVersionId===version.id&&latest?.id===producingTaskId&&latest?.status==='completed'&&latestRevisionId===project.confirmedRevisionId&&project.headRevisionId===project.confirmedRevisionId&&revision?.productionDigest===version.productionDigest;
   if(input.action!=='revoke'&&!validFinal)throw new ConflictException('APPROVAL_STALE: this is not the current verified final.');
   const decision=await tx.reviewDecision.create({data:{workspaceId:w,projectId:p,subjectType:'file_version',fileVersionId:version.id,action:input.action,contentDigest:version.sha256,dependencyDigest:digest,purpose:'production_review',actorUserId:userId,reason:input.reason}});
   if(input.action==='approve'){
    const review={reviewStatus:'approved',reviewedById:userId,reviewedAt:new Date(),reviewNote:input.reason};
    if(version.agentArtifactId)await tx.asset.updateMany({where:{workspaceId:w,projectId:p,agentArtifactId:version.agentArtifactId},data:review});
    if(producingTaskId)await tx.asset.updateMany({where:{workspaceId:w,projectId:p,agentTaskId:producingTaskId,metadata:{path:['fileVersionId'],equals:version.id}},data:review});
    if(isToolLibraryFinal)await tx.asset.updateMany({where:{workspaceId:w,projectId:p,role:'final_video'},data:review});
    // Approving the current verified final is 确认成片: the work becomes finalized (定稿 vN).
    await finalizeWork(tx,{workspaceId:w,projectId:p,userId,videoVersionId:version.id,source:'production_review'});
   }else{
    await unfinalizeWorkIfMaster(tx,{workspaceId:w,projectId:p,userId,videoVersionId:version.id,reason:input.reason});
   }
   await tx.contentProject.update({where:{id:p},data:{generation:{increment:1}}});
   await tx.auditEvent.create({data:{workspaceId:w,actorUserId:userId,action:'creator_project.file_reviewed',entityType:'ReviewDecision',entityId:decision.id,metadata:{projectId:p,fileId:ref.fileId,fileVersionId:version.id,action:input.action,sha256:version.sha256,dependencyDigest:digest}}});
   return {decisionId:decision.id,fileVersionId:version.id,effectiveEligibility:input.action==='approve',generation:project.generation+1};
  });
  if(input.action==='reject'){
   this.retrospective?.scheduleAutomaticRetrospective(w,p,{trigger:'review_changes_requested',reviewAction:input.action,reviewReason:input.reason});
  }
  return result;
 }
}
