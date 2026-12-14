import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Prisma } from '@maxsocial/db';
import { extractionTaskSchema, extractionProposalSchema, extractionApprovalSchema } from '@maxsocial/shared';
import { finishReferenceExtraction, pinReusableVisualAssets } from './reference-extraction.js';
import { canonicalDigest } from './creator-contract.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';

const proposal=extractionProposalSchema.parse({summary:'测试素材提取方案',duration:10,
  coverage:{visualReview:true,ocr:true,asr:false,audioSeparation:false,limitations:['未分析音频']},
  items:[{id:'relay',kind:'motion',name:'接力',purpose:'展示对象连续交接',source:{start:1,end:4,evidence:'对象先后移动到目标'},
    mechanism:'同一个对象从源移到目标',appearance:'细线边框',inputs:[{name:'headline',type:'text',description:'可替换标题'}],
    timing:{trigger:'讲到交接',enter:.3,hold:1,exit:.3},sampleSeconds:3,limitations:[]}],uncertainties:[]});
assert.equal(extractionProposalSchema.safeParse({...proposal,items:[{...proposal.items[0],source:{start:4,end:3,evidence:'wrong'}}]}).success,false);
assert.equal(extractionProposalSchema.safeParse({...proposal,items:[proposal.items[0],proposal.items[0]]}).success,false);
assert.equal(extractionApprovalSchema.safeParse({proposalDigest:'a'.repeat(64),selectedIds:['relay']}).success,false);
const request=extractionTaskSchema.parse({id:'extraction-a',generation:2,action:'produce',source:{versionId:'source-a',filename:'fixture.mp4',
  contentType:'video/mp4',byteSize:32,sha256:'b'.repeat(64)},skill:{versionId:'rea-a',entrySha256:'c'.repeat(64),
    source:{id:'rea-video',repository:'JuneYaooo/rea-video',commit:'d'.repeat(40)}},proposal,proposalDigest:canonicalDigest(proposal),selectedIds:['relay'],
  renderer:{id:'shotcraft',repository:'Vincentwei1021/video-shotcraft',commit:'e'.repeat(40)}});
assert.equal(extractionTaskSchema.safeParse({...request,renderer:undefined}).success,false);
const task={id:'task-a',workspaceId:'workspace-a',projectId:'project-a',projectRevisionId:'revision-a',activeRunId:'run-a',
  capabilityGrantId:'grant-a',inputDigest:canonicalDigest(request),input:{targetRuntimeId:'runtime-a',referenceExtraction:request}};
const qa={passed:true,summary:'原片对照和可变内容测试通过',checks:[{assetId:'relay',passed:true,evidence:'看到了源、交接与目标状态，替换文字后动作一致',findings:[]}]};
const root=await mkdtemp(join(tmpdir(),'maxsocial-reference-contract-')),before=process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR;
process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR=root;
let status='',registered=0,writes=0,stale=false;
const tx={
  $queryRaw:async()=>[{id:request.id}],
  referenceExtraction:{findFirst:async(args:unknown)=>{assert.match(JSON.stringify(args),/workspace-a/);return stale?null:{id:request.id,projectId:'project-a',
    generation:2,project:{status:'planning'},sourceVersionId:'source-a',sourceSha256:request.source.sha256,skillVersionId:'rea-a',
    approvedBy:'user-a',approvedDigest:request.proposalDigest};},update:async({data}:{data:{status:string}})=>{status=data.status;}},
  contentProject:{update:async()=>({})},
  capabilityGrant:{findFirst:async()=>({resources:{referenceExtraction:request}})},
  file:{create:async()=>{writes++;return{id:'file-'+writes};},update:async()=>({})},
  storageObject:{create:async()=>({id:'storage-'+writes})},
  fileVersion:{create:async()=>({id:'version-'+writes})},fileReference:{create:async()=>({id:'ref-'+writes})},
  visualAsset:{create:async()=>({id:'asset-a'})},visualAssetVersion:{create:async()=>{registered++;}},auditEvent:{create:async()=>({})}
} as unknown as Prisma.TransactionClient;
try{
  const artifacts: Parameters<typeof finishReferenceExtraction>[4]=[];
  for(const [i,role]of ['bundle','qa','sample:relay','comparison:relay','variation:relay'].entries()){
    // Synthetic bytes only: this tests server import fencing, not a real media decoder.
    const video=role.includes(':');const bytes=role==='qa'?Buffer.from(JSON.stringify(qa)):role==='bundle'?Buffer.from([0x1f,0x8b,0,0]):Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisomTEST')]);const id='artifact-'+i,path=managedArtifactPath('workspace-a',id);
    await mkdir(dirname(path),{recursive:true});await writeFile(path,bytes);
    artifacts.push({id,runId:'run-a',storageUrl:'maxsocial-artifact://'+id,filename:role.replace(':','-')+'.test',contentType:video?'video/mp4':role==='bundle'?'application/gzip':'application/json',
      byteSize:bytes.length,kind:video?'video':role==='bundle'?'archive':'report',metadata:{referenceExtraction:{id:request.id,role,sha256:createHash('sha256').update(bytes).digest('hex')}}});
  }
  await assert.rejects(()=>finishReferenceExtraction(tx,task,'completed',{proposalDigest:request.proposalDigest,qa:{...qa,passed:false}},artifacts),/不能入库/);
  assert.equal(registered,0);assert.equal(writes,0);
  stale=true;await assert.rejects(()=>finishReferenceExtraction(tx,task,'completed',{qa},artifacts),/已过期/);stale=false;
  await assert.rejects(()=>finishReferenceExtraction(tx,{...task,inputDigest:'f'.repeat(64)},'completed',{qa},artifacts),/版本不符/);
  await finishReferenceExtraction(tx,task,'completed',{qa,proposalDigest:request.proposalDigest},artifacts);
  assert.equal(registered,1);assert.equal(status,'ready');assert.equal(writes,5);
  const beforeWrites=writes;
  await assert.rejects(()=>finishReferenceExtraction(tx,task,'completed',{qa,proposalDigest:request.proposalDigest},artifacts.map(a=>({...a,metadata:{referenceExtraction:{...(a.metadata as {referenceExtraction:object}).referenceExtraction,sha256:'0'.repeat(64)}}}))),/校验失败/);
  assert.equal(writes,beforeWrites);
  await assert.rejects(()=>finishReferenceExtraction(tx,task,'completed',{qa,proposalDigest:request.proposalDigest},artifacts.map(a=>({...a,runId:'old-run'}))),/当前任务/);
  assert.equal(writes,beforeWrites);
  await assert.rejects(()=>pinReusableVisualAssets(tx,'workspace-a','project-a',[{versionId:'asset-a',reason:'test'}],'lemo'),/兼容/);
  assert.deepEqual(await pinReusableVisualAssets(tx,'workspace-a','project-a',[],'lemo'),[]);
  const configuration={item:proposal.items[0],engine:'remotion',entry:'src/ReusableScene.tsx',export:'ReusableScene',props:{assetId:'relay'},
    compatibility:['shotcraft'],source:{versionId:'source-a',sha256:'b'.repeat(64),segment:proposal.items[0].source},
    extractionSkillVersionId:'rea-a',proposalDigest:request.proposalDigest};
  const bundle={fileId:'bundle-file',versionId:'bundle-version',referenceId:'original-reference',sha256:'f'.repeat(64)};
  const accepted={id:'visual-version',asset:{kind:'motion',name:'接力'},extractionId:request.id,configuration,
    files:{bundle},qa:{passed:true},digest:canonicalDigest({configuration,bundle:bundle.sha256})};
  const selectionTx={visualAssetVersion:{findFirst:async({where}:{where:{workspaceId:string;id:string}})=>{
    assert.equal(where.workspaceId,'workspace-a');assert.equal(where.id,'visual-version');return accepted;
  }},fileVersion:{findFirst:async({where}:{where:{workspaceId:string;id:string;sha256:string}})=>{
    assert.equal(where.workspaceId,'workspace-a');assert.equal(where.id,'bundle-version');assert.equal(where.sha256,bundle.sha256);
    return{id:'bundle-version',fileId:'bundle-file',byteSize:20};
  }},fileReference:{upsert:async({create}:{create:{projectId:string;ownerKind:string;ownerKey:string}})=>{
    assert.deepEqual([create.projectId,create.ownerKind,create.ownerKey],['target-project','project','project:target-project']);return{id:'pinned-reference'};
  }}} as unknown as Prisma.TransactionClient;
  const selected=await pinReusableVisualAssets(selectionTx,'workspace-a','target-project',[{versionId:'visual-version',reason:'解释对象接力'}],'shotcraft');
  assert.equal(selected[0].versionId,'visual-version');assert.equal(selected[0].bundle.versionId,'bundle-version');
  assert.equal(selected[0].bundle.referenceId,'pinned-reference');
  accepted.digest='0'.repeat(64);
  await assert.rejects(()=>pinReusableVisualAssets(selectionTx,'workspace-a','target-project',[{versionId:'visual-version',reason:'test'}],'shotcraft'),/版本不符/);
  console.log('PASS reference extraction: approval gate, source bounds, stale/run/hash fences, QA rejection, canonical import and adapter compatibility.');
}finally{if(before===undefined)delete process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR;else process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR=before;await rm(root,{recursive:true,force:true});}
