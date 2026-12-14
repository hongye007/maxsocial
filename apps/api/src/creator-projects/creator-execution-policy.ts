import {retainProductionImages,type MaterialPin} from './production-materials.js';
import {ConflictException,ForbiddenException} from '@nestjs/common';
import type {Prisma} from '@maxsocial/db';
import {canonicalDigest} from './creator-contract.js';
export type V2Binding={projectRevisionId:string;grantId:string;planDigest:string;expectedGeneration:number;productionDigest:string};
export async function requireExecutionGrant(tx:Pick<Prisma.TransactionClient,'capabilityGrant'|'workspaceMember'>,id:string,workspaceId:string,projectId:string,runtimeId?:string){
 const grant=await tx.capabilityGrant.findFirst({where:{id,workspaceId,projectId,status:'active',expiresAt:{gt:new Date()}}});
 if(!grant||(runtimeId&&grant.runtimeId!==runtimeId))throw new ForbiddenException('GRANT_REVOKED');
 const member=await tx.workspaceMember.findUnique({where:{workspaceId_userId:{workspaceId,userId:grant.subjectUserId}}});
 if(!member||member.disabledAt||member.role==='viewer')throw new ForbiddenException('GRANT_REVOKED');
 return grant;
}
export async function requireCreatorLaunch(tx:Prisma.TransactionClient,project:{id:string;workspaceId:string;generation:number;headRevisionId:string|null;confirmedRevisionId:string|null},binding:V2Binding|undefined,userId:string,preparationId?:string){
 if(!project.headRevisionId){if(binding)throw new ConflictException('Project is not a managed creator project.');return null;}
 if(!binding||project.headRevisionId!==project.confirmedRevisionId||binding.projectRevisionId!==project.confirmedRevisionId||binding.expectedGeneration!==project.generation)throw new ConflictException('CONTEXT_CONFLICT: confirmed creator revision required.');
 const grant=await requireExecutionGrant(tx,binding.grantId,project.workspaceId,project.id);
 const resources=grant.resources as Record<string,unknown>;
 const revision=await tx.projectRevision.findUniqueOrThrow({where:{id:binding.projectRevisionId}});
 if(grant.subjectUserId!==userId||grant.planDigest!==binding.planDigest||resources.preparationTaskId!==preparationId||resources.productionDigest!==binding.productionDigest||revision.productionDigest!==binding.productionDigest)throw new ForbiddenException('GRANT_DENIED');
 const selection=revision.skillSelection as Record<string,unknown>|null;
 if(!selection||selection.manifestDigest!==resources.manifestDigest)throw new ConflictException('MANIFEST_INVALID');
 if(preparationId){
  const check=await tx.agentTask.findFirst({where:{id:preparationId,workspaceId:project.workspaceId,projectId:project.id},select:{input:true}});
  const pins=(check?.input as {managedGithubPreparation?:{materialPins?:MaterialPin[]}}|undefined)?.managedGithubPreparation?.materialPins;
  if(pins)await retainProductionImages(tx,project.workspaceId,project.id,pins);
 }
 return {projectRevisionId:revision.id,capabilityGrantId:grant.id,inputDigest:canonicalDigest({revisionId:revision.id,productionDigest:revision.productionDigest,fingerprint:resources.preparationFingerprint,manifestDigest:resources.manifestDigest})};
}
