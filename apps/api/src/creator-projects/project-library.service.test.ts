import assert from 'node:assert/strict';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import { mediaOrientation, ProjectLibraryService, type ProjectVideoProbe } from './project-library.service.js';

const workspaceId='workspace-1', projectId='project-1', userId='user-1';
const revision={id:'revision-1',productionDigest:'a'.repeat(64)};
const storage={id:'storage-1',key:'stored-video',state:'committed'};
const source={
  id:'reference-upload',fileId:'library-file',versionId:'upload-version',role:'library_upload',
  file:{id:'library-file',originProjectId:projectId,state:'active'},
  version:{id:'upload-version',filename:'promo.mp4',contentType:'video/mp4',storageObjectId:storage.id,storageObject:storage,
    sha256:'b'.repeat(64),byteSize:2048}
};

function fixture(options:{confirmed?:boolean;source?:typeof source|null;media?:{width:number;height:number;duration:number};parent?:{id:string;ordinal:number}|null;pinnedVersionId?:string}={}) {
  const tasks:Array<Record<string,unknown>>=[];
  const versions:Array<Record<string,unknown>>=[];
  const references:Array<Record<string,unknown>>=[];
  const events:Array<Record<string,unknown>>=[];
  const audits:Array<Record<string,unknown>>=[];
  const assets:Array<Record<string,unknown>>=[];
  const updates:Array<Record<string,unknown>>=[];
  const parent=options.parent===undefined?{id:'historical-final-v1',ordinal:1}:options.parent;
  const output={id:'final-file',headVersionId:parent?.id??null};
  const project={id:projectId,headRevisionId:revision.id,confirmedRevisionId:options.confirmed===false?'older-revision':revision.id,headRevision:revision,
    stageMetadata:{conversationVideoVersionId:options.pinnedVersionId}};
  const projectUpdates:Array<Record<string,unknown>>=[];
  const tx={
    contentProject:{
      updateMany:async()=>({count:1}),
      findUniqueOrThrow:async()=>project,
      update:async({data}:{data:Record<string,unknown>})=>{projectUpdates.push(data);return project;}
    },
    fileReference:{
      findFirst:async()=>options.source===undefined?source:options.source,
      create:async({data}:{data:Record<string,unknown>})=>{references.push(data);return data;}
    },
    agentTask:{
      findFirst:async({where}:{where:{requestKey:{in:string[]}}})=>tasks.find(task=>where.requestKey.in.includes(String(task.requestKey)))??null,
      create:async({data}:{data:Record<string,unknown>})=>{const task={id:`task-${tasks.length+1}`,...data};tasks.push(task);return task;}
    },
    agentEvent:{create:async({data}:{data:Record<string,unknown>})=>{events.push(data);return data;}},
    file:{
      upsert:async()=>output,
      update:async({data}:{data:Record<string,unknown>})=>{updates.push(data);return output;}
    },
    fileVersion:{
      findUniqueOrThrow:async()=>parent,
      findFirst:async({where}:{where:{provenance?:{equals?:string};taskId?:string}})=>versions.find(version=>version.taskId===where.taskId||
        (version.provenance as {operatorImportTaskId?:string}|undefined)?.operatorImportTaskId===where.provenance?.equals)??null,
      create:async({data}:{data:Record<string,unknown>})=>{const version={id:`final-version-${versions.length+2}`,...data};versions.push(version);return version;}
    },
    asset:{
      findFirst:async({where}:{where:{agentTaskId:string}})=>assets.find(asset=>asset.agentTaskId===where.agentTaskId)??null,
      create:async({data}:{data:Record<string,unknown>})=>{assets.push(data);return data;}
    },
    auditEvent:{create:async({data}:{data:Record<string,unknown>})=>{audits.push(data);return data;}}
  };
  const creator={command:async(_u:string,_w:string,_operation:string,_key:string,_input:unknown,run:(transaction:unknown)=>Promise<unknown>)=>run(tx)};
  const probe:ProjectVideoProbe=async()=>options.media??{width:1080,height:1920,duration:40.04};
  const service=new ProjectLibraryService({} as never,{} as never,creator as never,probe);
  return {service,tasks,versions,references,events,audits,assets,updates,parent,projectUpdates};
}

assert.equal(mediaOrientation({width:1080,height:1920}),'vertical');
assert.equal(mediaOrientation({width:1920,height:1080}),'non_vertical');

for(const unavailable of [null,{...source,version:{...source.version,contentType:'image/png'}}]){
  const {service}=fixture({source:unavailable as typeof source|null});
  await assert.rejects(()=>service.change(userId,workspaceId,projectId,'active-upload-check-0001',{action:'promote_final',versionId:'upload-version'}),NotFoundException);
}

{
  const {service}=fixture({confirmed:false});
  await assert.rejects(()=>service.change(userId,workspaceId,projectId,'confirmed-brief-check-01',{action:'promote_final',versionId:'upload-version'}),ConflictException);
}

{
  const {service}=fixture({media:{width:1920,height:1080,duration:40}});
  await assert.rejects(()=>service.change(userId,workspaceId,projectId,'vertical-video-check-001',{action:'promote_final',versionId:'upload-version'}),BadRequestException);
}

{
  const state=fixture();
  const first=await state.service.change(userId,workspaceId,projectId,'promote-final-first-0001',{action:'promote_final',versionId:'upload-version'}) as {taskId:string;fileVersionId:string};
  const second=await state.service.change(userId,workspaceId,projectId,'promote-final-replay-001',{action:'promote_final',versionId:'upload-version'}) as {replayed:boolean;taskId:string;fileVersionId:string};
  assert.equal(second.replayed,true);
  assert.equal(second.taskId,first.taskId);
  assert.equal(second.fileVersionId,first.fileVersionId);
  assert.equal(state.tasks.length,1,'replay must not create a second task');
  assert.equal(state.versions.length,1,'replay must not create a second FileVersion');
  assert.equal(state.references.length,1,'replay must not create a second reference');
  assert.equal(state.assets.length,1,'the exact uploaded FileVersion must have one release-media projection');
  assert.equal((state.assets[0]?.metadata as {fileVersionId?:string})?.fileVersionId,first.fileVersionId);
  assert.equal(state.versions[0]?.storageObjectId,storage.id,'the exact uploaded StorageObject must be reused');
  assert.equal(state.versions[0]?.parentVersionId,state.parent?.id,'the historical final must remain the parent');
  assert.equal(state.versions[0]?.ordinal,2,'the final candidate must append a version');
  assert.equal(state.tasks[0]?.projectRevisionId,undefined,'an operator import must not fabricate a Runtime capability binding');
  assert.equal((state.tasks[0]?.input as {projectRevisionId?:string})?.projectRevisionId,revision.id,'the task input must retain the exact Brief revision');
  assert.equal(state.versions[0]?.projectRevisionId,revision.id,'the final FileVersion must bind the exact Brief revision');
  assert.equal(state.versions[0]?.taskId,undefined,'an uploaded final must not masquerade as a Runtime artifact');
  assert.equal((state.versions[0]?.provenance as {kind?:string})?.kind,'user_upload');
  assert.equal((state.versions[0]?.provenance as {operatorImportTaskId?:string})?.operatorImportTaskId,first.taskId);
  assert.equal(state.audits.length,1);
  assert.equal(state.events.length,1);
}

console.log('PASS project library exact-version final promotion');

{
  const state=fixture({pinnedVersionId:source.versionId,media:{width:1920,height:1080,duration:40}});
  const review={action:'review_conversation_video',versionId:source.versionId,decision:'changes_requested',note:'Hold the opening shot longer'} as const;
  await assert.rejects(()=>state.service.change(userId,workspaceId,projectId,'preview-review-stale-001',
    {...review,versionId:'previous-version'}),ConflictException);
  await assert.rejects(()=>state.service.change(userId,workspaceId,projectId,'preview-review-empty-001',
    {...review,note:''}),BadRequestException);
  await state.service.change(userId,workspaceId,projectId,'preview-review-change-001',review);
  await state.service.change(userId,workspaceId,projectId,'preview-review-approve-01',{...review,decision:'approved',note:''});
  const reviews=state.projectUpdates.map(update=>(update.stageMetadata as Record<string,unknown>).conversationVideoReview as {versionId:string;decision:string;note:string;reviewedAt:string;reviewedById:string});
  assert.ok(reviews.every(review=>review.reviewedById===userId&&Number.isFinite(Date.parse(review.reviewedAt))));
  assert.deepEqual(reviews.map(({versionId,decision,note})=>({versionId,decision,note})),[
    {versionId:source.versionId,decision:'changes_requested',note:review.note},
    {versionId:source.versionId,decision:'approved',note:''},
  ]);
  assert.equal(state.tasks.length,0);
  assert.equal(state.versions.length,0);
  assert.equal(state.audits.length,2);
}
