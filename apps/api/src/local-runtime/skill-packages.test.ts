import assert from 'node:assert/strict';
import type { Prisma } from '@maxsocial/db';
import { SkillPackageController } from './skill-package.controller.js';
import { creativeSkillCandidates, finishSkillPackage, resolveSkillPackage } from './skill-packages.js';
import { usableSkillPackageAssets, lemoCommonStyleIds, skillPackageManifestSchema } from '@maxsocial/shared';
import { canonicalDigest } from '../creator-projects/creator-contract.js';

const source={id:'test-film',repository:'example/film',commit:'a'.repeat(40)};
const manifest={schemaVersion:'maxsocial.skill-package.v1',source,entry:'SKILL.md',entrySha256:'b'.repeat(64),adapter:'shotcraft',analysis:{name:'Test Film',description:'制作影片',capabilities:[{id:'video',description:'影片',inputs:['script'],outputs:['mp4']}],requirements:[]},assets:[{id:'paper',name:'Paper',kind:'template',sourcePath:'template.md',description:'纸上'}],dependencies:[{name:'node',scope:'package',available:true}]};
let active=true;const registered:string[]=[];
const metadata={active:true,runtimeId:'runtime_a',activeVersionId:'version_a'};
const version={id:'version_a',manifest,manifestDigest:canonicalDigest(manifest)};
const tx={
 workspace:{update:async()=>({})},
 skill:{findUnique:async()=>null,upsert:async()=>({id:'skill_a'}),update:async()=>({}),findMany:async()=>[{id:'skill_a',metadata:{...metadata,active},versions:[version]}]},
 skillVersion:{upsert:async()=>version},
 template:{upsert:async(args:{create:{key:string}})=>{registered.push(args.create.key);return{id:'template_a'};}},
 templateVersion:{upsert:async()=>({})},auditEvent:{create:async()=>({})}
} as unknown as Prisma.TransactionClient;
await finishSkillPackage(tx,{id:'task_a',workspaceId:'workspace_a',runtimeId:'runtime_a',input:{skillPackage:{action:'install',source,actorUserId:'user_a'}}},{manifest});
assert.deepEqual(registered,['package:test-film:paper']);
await assert.rejects(()=>finishSkillPackage(tx,{id:'task_a',workspaceId:'workspace_a',runtimeId:'runtime_a',input:{skillPackage:{action:'install',source:{...source,commit:'c'.repeat(40)},actorUserId:'user_a'}}},{manifest}),/版本与任务不一致/);
assert.equal((await creativeSkillCandidates(tx,'workspace_a','runtime_a')).length,1);
assert.equal((await creativeSkillCandidates(tx,'workspace_a','runtime_other')).length,0);
active=false;assert.equal((await creativeSkillCandidates(tx,'workspace_a','runtime_a')).length,0);active=true;
const oldFetch=globalThis.fetch;let networkCalls=0;
globalThis.fetch=async()=>{networkCalls++;return new Response(JSON.stringify({sha:source.commit}),{status:200});};
try{
 assert.equal((await resolveSkillPackage('https://github.com/example/film')).commit,source.commit);
 await assert.rejects(()=>resolveSkillPackage('http://127.0.0.1/internal'));
 assert.equal(networkCalls,1,'invalid sources must not reach the network');
}finally{globalThis.fetch=oldFetch;}

let running=1,references=0,disabled=false,cleanup=0,bindingsRemoved=false;
const uninstallTx={referenceExtraction:{count:async()=>0},workspace:{update:async()=>({})},skill:{findFirst:async()=>({id:'skill_a',slug:'package-test-film',metadata:{runtimeId:'runtime_a'},versions:[{id:'version_a',manifest}]}),update:async()=>{disabled=true;}},agentTask:{count:async(args:{where:{input?:unknown}})=>args.where.input?0:running,create:async()=>{cleanup++;return{id:'cleanup_a'};}},projectRevision:{count:async()=>references},virtualTeamRoleSkill:{deleteMany:async()=>{bindingsRemoved=true;}},agentRuntime:{findFirst:async()=>({capabilities:['skill_packages_v1']})},auditEvent:{create:async()=>({})}};
const db={$transaction:async(fn:(tx:unknown)=>unknown)=>fn(uninstallTx)};
const controller=new SkillPackageController({requireSession:async()=>({userId:'user_a'})} as never,db as never,{requireRole:async()=>{},requireMembership:async()=>{}} as never);
await assert.rejects(()=>controller.uninstall({} as never,'workspace_a','skill_a',{confirmation:'UNINSTALL_SKILL_PACKAGE'}),/任务执行中/);
assert.equal(disabled,false);running=0;references=2;
const retained=await controller.uninstall({} as never,'workspace_a','skill_a',{confirmation:'UNINSTALL_SKILL_PACKAGE'});
assert.equal(retained.retainedForProjects,true);assert.equal(cleanup,0);assert.equal(bindingsRemoved,true);
references=0;await controller.uninstall({} as never,'workspace_a','skill_a',{confirmation:'UNINSTALL_SKILL_PACKAGE'});
assert.equal(cleanup,1);
console.log('Skill installation bindings, version checks, source validation and uninstall reference protection passed.');


const lemoManifest=skillPackageManifestSchema.parse({...manifest,adapter:'lemo',source:{...source,id:'lemo-opuscar',repository:'lemomo-ai/lemo-opuscar'},
 assets:[...lemoCommonStyleIds,'watercolor','desktop-flythrough','_template'].map(id=>({id,name:id,kind:'style',sourcePath:`styles/${id}/STYLE.md`,description:id}))});
const digestBefore=canonicalDigest(lemoManifest);
assert.deepEqual(usableSkillPackageAssets(lemoManifest).map(asset=>asset.id),[...lemoCommonStyleIds]);
assert.equal(lemoManifest.assets.length,9,'Catalog curation must not rewrite a locked source manifest.');
assert.equal(canonicalDigest(lemoManifest),digestBefore);
const lemoTx={skill:{findMany:async()=>[{metadata:{active:true,runtimeId:'runtime_a',activeVersionId:'lemo_version'},versions:[{id:'lemo_version',manifest:lemoManifest}]}]}} as unknown as Prisma.TransactionClient;
assert.deepEqual((await creativeSkillCandidates(lemoTx,'workspace_a','runtime_a'))[0].styles.map(asset=>asset.id),[...lemoCommonStyleIds],'The Agent and asset library use the same six Lemo choices.');
assert.deepEqual(usableSkillPackageAssets(skillPackageManifestSchema.parse({...lemoManifest,source:{...source,repository:'example/custom-film'}})).map(asset=>asset.id),[...lemoCommonStyleIds,'watercolor','desktop-flythrough'],'Other Skills retain their assets.');
console.log('Lemo catalog exposes six choices consistently without mutating locked versions or other Skills.');
