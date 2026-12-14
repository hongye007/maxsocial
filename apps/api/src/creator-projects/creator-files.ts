import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { websiteResearchEvidenceSchema } from '@maxsocial/shared';
import {BadRequestException,ConflictException} from '@nestjs/common';
import {mixedSourceRecipe,nativeProductionMode,nativeProductionRecipeId,nativeProductionRoles,productionArtifactSchema,remotionRecipeId,remotionOutputRoles} from '@maxsocial/shared';
import type {Prisma} from '@maxsocial/db';
import {canonicalDigest} from './creator-contract.js';

/** Matches runtime-cli/src/website-materials.ts canonicalJson: normalizes float precision across Postgres jsonb round-trips and sorts assets by path. */
function canonicalWebsiteEvidenceDigest(value: unknown): string {
  const sort = (input: unknown): unknown => typeof input === 'number'
    ? (Number.isFinite(input) ? Number(input.toPrecision(12)) : input)
    : Array.isArray(input)
    ? input.map(sort)
    : input && typeof input === 'object'
      ? Object.fromEntries(
          Object.entries(input as Record<string, unknown>)
            .filter(([, item]) => item !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([key, item]) => [key, sort(item)])
        )
      : input;
  const normalized = value && typeof value === 'object' && 'assets' in value && Array.isArray((value as { assets: unknown[] }).assets)
    ? { ...(value as Record<string, unknown>), assets: [...(value as { assets: Array<{ path?: string }> }).assets].sort((a, b) => String(a.path).localeCompare(String(b.path))) }
    : value;
  return createHash('sha256').update(JSON.stringify(sort(normalized))).digest('hex');
}
type Artifact={id:string;filename:string;contentType:string;byteSize:number;kind:string;runId:string|null;storageUrl:string|null;metadata:Prisma.JsonValue|null};
export async function importCreatorArtifacts(tx:Prisma.TransactionClient,task:{id:string;workspaceId:string;projectId:string|null;projectRevisionId:string|null;inputDigest:string|null;input:Prisma.JsonValue},artifacts:Artifact[], remotionReviewOnly = false){
 if(!task.projectRevisionId||!task.projectId)return;
 const revision=await tx.projectRevision.findUniqueOrThrow({where:{id:task.projectRevisionId}});
 const website = websiteResearchEvidenceSchema.safeParse((task.input as {websiteEvidence?:unknown}).websiteEvidence);
 const outputs=artifacts.map(a=>{const metadata=a.metadata as Record<string,unknown>|null;const p=productionArtifactSchema.safeParse(metadata?.production);if(!p.success||a.storageUrl!==`maxsocial-artifact://${a.id}`||!a.runId)throw new BadRequestException('Uploaded canonical creator artifact required.');const manifest = { ...p.data };
 // Recover the first website checkpoint, whose research document used the sources role.
 if (website.success && manifest.role === 'sources' && a.filename === '网站调研.json') manifest.role = 'website_research';
 return{artifact:a,manifest,metadata};});
 const native=(task.input as {nativeProduction?:{preset:string;images:unknown[];skill:string;skillMode:string;materialPins?:unknown[];library?:{configuration?:{secondsPerImage?:number}}}}).nativeProduction;
 const mode=nativeProductionMode(native?.preset);
 const alignment=(task.input as {conversationAlignment?:Prisma.JsonObject}).conversationAlignment;
 const mixed=(task.input as {mixedSource?:{templateVersion?:string;materialPolicy?:string}}).mixedSource;
 const remotion=(task.input as {remotionProduction?:unknown}).remotionProduction;
 const timestampedGithub = (task.input as {preparation?: {narrationProvider?: string}}).preparation?.narrationProvider === 'elevenlabs';
 let expectedRoles:readonly string[]=remotion?(remotionReviewOnly?remotionOutputRoles.filter(role=>role!=='preview'&&role!=='final_video'):remotionOutputRoles):mixed?['preview','final_video','script','sources','qa_report','subtitles',...((mixed.templateVersion==='1.1.0'||mixed.materialPolicy)?['caption_timing']:[])]:alignment?['preview','final_video','script','sources','qa_report','subtitles']:mode&&native?nativeProductionRoles(mode,native.images.length):['preview','final_video','script','sources','qa_report',...(timestampedGithub?['subtitles','caption_timing']:[])];
 if (remotion && ((task.input as {creativeSkill?:unknown}).creativeSkill || outputs.some(o => o.manifest.role === 'editable_project'))) expectedRoles = [...expectedRoles, 'editable_project'];
 if (remotion && website.success) expectedRoles = [...expectedRoles, 'website_research'];
 const recipeId=remotion?remotionRecipeId:mixed?mixedSourceRecipe:alignment?'narration-alignment':native?nativeProductionRecipeId:'github-trending-video';
 const valid=outputs.length===expectedRoles.length && expectedRoles.every(role=>outputs.filter(o=>o.manifest.role===role).length===1)
   && outputs.every(({artifact,manifest})=>manifest.recipeId===recipeId
     && (!manifest.role.startsWith('image_') || (artifact.kind==='image'&&artifact.contentType==='image/png'&&manifest.width===1080&&manifest.height===1350))
     && (!['preview','final_video'].includes(manifest.role) || (artifact.kind==='video'&&artifact.contentType==='video/mp4')));
 const mixedVideo=outputs.find(({manifest})=>manifest.role==='final_video')?.manifest;
 const mixedPreview=outputs.find(({manifest})=>manifest.role==='preview')?.manifest;
 const mixedValid=!mixed || Boolean(mixedVideo?.width===720 && mixedVideo.height===1280 &&
   mixedVideo.duration! >= 25 && mixedVideo.duration! <= 90 && mixedPreview?.width===360 &&
   mixedPreview.height===640 && Math.abs(mixedVideo.duration! - mixedPreview.duration!) < .15);
 if(!valid||!mixedValid)throw new BadRequestException('Trusted recipe output manifest does not match the production plan.');
 if (website.success) {
  const record = outputs.find(output => output.manifest.role === 'website_research');
  if (!record || website.data.workspaceId !== task.workspaceId) throw new BadRequestException('Website research output is missing or belongs to another workspace.');
  const content = JSON.parse(await readFile(managedArtifactPath(task.workspaceId, record.artifact.id), 'utf8'));
  delete content.observations; delete content.actions;
  const saved = websiteResearchEvidenceSchema.safeParse(content);
  if (!saved.success || canonicalWebsiteEvidenceDigest(saved.data) !== canonicalWebsiteEvidenceDigest(website.data)) throw new BadRequestException('Website research output does not match the locked evidence.');
 }
 for(const {artifact:a,manifest:m,metadata} of outputs){
  const previous=await tx.fileVersion.findUnique({where:{agentArtifactId:a.id}});
  if(previous){if(previous.sha256!==m.sha256||previous.productionDigest!==revision.productionDigest)throw new ConflictException('Artifact file mapping differs.');continue;}
  const file=await tx.file.upsert({where:{workspaceId_originProjectId_outputRole:{workspaceId:task.workspaceId,originProjectId:task.projectId,outputRole:m.role}},create:{workspaceId:task.workspaceId,originProjectId:task.projectId,outputRole:m.role,defaultName:a.filename,kind:a.kind},update:{}});
  const object=await tx.storageObject.upsert({where:{workspaceId_backend_key:{workspaceId:task.workspaceId,backend:'managed_artifact',key:a.id}},create:{workspaceId:task.workspaceId,backend:'managed_artifact',key:a.id,sha256:m.sha256,byteSize:a.byteSize,state:'committed'},update:{}});
  if(object.sha256!==m.sha256||object.byteSize!==a.byteSize)throw new ConflictException('Managed storage identity differs.');
  const parent=file.headVersionId?await tx.fileVersion.findUniqueOrThrow({where:{id:file.headVersionId}}):null;
  const media=JSON.parse(JSON.stringify({width:m.width,height:m.height,duration:m.duration}));
  const selection=revision.skillSelection as Prisma.InputJsonObject|null;
  const provenance=JSON.parse(JSON.stringify({projectRevisionId:revision.id,sourceIds:revision.sourceIds,skillSelection:selection,...(alignment?{conversationAlignment:alignment}:{}),...(native?{creationPreset:native.preset,workflowSkill:native.skill,workflowMode:native.skillMode,...(native.materialPins?{materialPins:native.materialPins}:{})}:{}),recipeId:m.recipeId,recipeVersion:m.recipeVersion,taskId:task.id,taskInputDigest:task.inputDigest,lineage:metadata?.lineage??null,rights:'internal_acceptance_only'}));
  const version=await tx.fileVersion.create({data:{workspaceId:task.workspaceId,fileId:file.id,ordinal:(parent?.ordinal??0)+1,parentVersionId:parent?.id,storageObjectId:object.id,agentArtifactId:a.id,taskId:task.id,runId:a.runId,projectRevisionId:revision.id,filename:a.filename,sha256:m.sha256,byteSize:a.byteSize,contentType:a.contentType,media,provenance,productionDigest:revision.productionDigest}});
  await tx.file.update({where:{id:file.id},data:{headVersionId:version.id,revision:{increment:1}}});
  await tx.fileReference.create({data:{workspaceId:task.workspaceId,projectId:task.projectId,fileId:file.id,versionId:version.id,role:m.role,ownerKind:'project',ownerKey:`project:${task.projectId}`,mode:'pinned'}});
 }
}
export type FileReader=Pick<Prisma.TransactionClient,'fileReference'|'agentTask'>;
export async function creatorFiles(db:FileReader,w:string,p:string){
 const refs=await db.fileReference.findMany({where:{workspaceId:w,projectId:p,NOT:{role:{startsWith:'library_'}}},orderBy:[{createdAt:'desc'},{id:'desc'}],include:{file:{select:{id:true,headVersionId:true,outputRole:true,defaultName:true}},version:{include:{storageObject:{select:{state:true}},reviewDecisions:{where:{projectId:p},orderBy:[{createdAt:'desc'},{id:'desc'}]}}}}});
 return refs.map(r=>({referenceId:r.id,fileId:r.fileId,headVersionId:r.file.headVersionId,role:r.role,version:{id:r.version.id,ordinal:r.version.ordinal,filename:r.version.filename,sha256:r.version.sha256,byteSize:r.version.byteSize,contentType:r.version.contentType,media:r.version.media,provenance:r.version.provenance,productionDigest:r.version.productionDigest,taskId:r.version.taskId,projectRevisionId:r.version.projectRevisionId,available:r.version.storageObject.state==='committed',dependencyDigest:fileDependencyDigest(r.version,r.role),decisions:r.version.reviewDecisions.map(d=>({id:d.id,action:d.action,contentDigest:d.contentDigest,dependencyDigest:d.dependencyDigest,actorUserId:d.actorUserId,reason:d.reason,createdAt:d.createdAt}))}}));
}
export function fileDependencyDigest(version:{productionDigest:string;provenance:Prisma.JsonValue;contentType:string;media:Prisma.JsonValue},role:string){return canonicalDigest({productionDigest:version.productionDigest,provenance:version.provenance,contentType:version.contentType,media:version.media,role,purpose:'production_review'});}
export async function creatorViewDigest(db:FileReader,project:{id:string;workspaceId:string;generation:number;headRevisionId:string|null;confirmedRevisionId:string|null}){
 const files=await creatorFiles(db,project.workspaceId,project.id);
 const tasks=await db.agentTask.findMany({where:{projectId:project.id,workspaceId:project.workspaceId,kind:{notIn:['prepared_project_check','project_copilot']}},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,status:true,inputDigest:true}});
 return canonicalDigest({generation:project.generation,headRevisionId:project.headRevisionId,confirmedRevisionId:project.confirmedRevisionId,tasks,files:files.map(f=>({fileId:f.fileId,head:f.headVersionId,versionId:f.version.id,available:f.version.available,decisions:f.version.decisions.map(d=>d.id)}))});
}
