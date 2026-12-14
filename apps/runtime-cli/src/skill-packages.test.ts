import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { skillPackageRepository, skillPackageSourceSchema, skillPackageManifestSchema, heartbeatAgentRuntimeInputSchema } from '@maxsocial/shared';
import { skillPackageDirectory, readInstalledSkillPackage, installedTaskSkillOptions, executeSkillPackage, installedPackageDigest, shotcraftPackageAssets } from './skill-packages.js';
import { validateSkillShots } from './creative-skill-production.js';
import type { AgentTask } from './runtime-client.js';

assert.equal(skillPackageRepository('https://github.com/VINCENTWEI1021/video-shotcraft.git')?.id,'video-shotcraft');
assert.equal(skillPackageRepository('https://github.com/team/ocr-skill')?.id,'team-ocr-skill');
for(const url of ['http://github.com/a/b','https://github.com.evil.test/a/b','https://u:pass@github.com/a/b','https://github.com/a/b?ref=x','https://github.com/a/b#x','file:///tmp/a'])assert.equal(skillPackageRepository(url),undefined);
const heart=heartbeatAgentRuntimeInputSchema.safeParse({capabilities:Array.from({length:24},(_,i)=>`cap_${i}`)});
assert.equal(heart.success,true,'an extensible runtime must not fail when installing its 21st capability');
assert.equal(skillPackageSourceSchema.safeParse({id:'../escape',repository:'a/b',commit:'a'.repeat(40)}).success,false);
const assets=shotcraftPackageAssets({cards:[{name:'focus',source:'references/focus.md',summary:'定位目标',styles:[{media:{url:'media/focus.mp4'}}]}]});
assert.equal(assets[0].previewUrl,'https://vincentwei1021.github.io/video-shotcraft/media/focus.mp4');
assert.throws(()=>validateSkillShots({shots:[{id:'s',start:1,end:3,description:'gap',assets:[],motion:'focus'}]},3,[]));
assert.throws(()=>validateSkillShots({shots:[{id:'s',start:0,end:3,description:'unknown',assets:['assets/missing.png'],motion:'focus'}]},3,[]));
assert.equal(validateSkillShots({shots:[{id:'s',start:0,end:3,description:'a',assets:['assets/real.png'],motion:'highlight result'}]},3,['assets/real.png']).length,1);

const root=await mkdtemp(join(tmpdir(),'maxsocial-skill-test-'));
const previous=process.env.MAXSOCIAL_RUNTIME_CONFIG;
process.env.MAXSOCIAL_RUNTIME_CONFIG=join(root,'runtime.json');
try{
 const scratch=join(root,'fixture');await mkdir(scratch);
 const git=(args:string[])=>execFileSync('git',args,{cwd:scratch,encoding:'utf8'}).trim();
 git(['init','-q']);await writeFile(join(scratch,'SKILL.md'),'# Fixture OCR\nRead local images with an installed OCR tool.');
 git(['add','SKILL.md']);git(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture']);
 const source={id:'fixture-ocr',repository:'fixture/ocr',commit:git(['rev-parse','HEAD'])};
 const directory=skillPackageDirectory('workspace_a',source);await mkdir(directory,{recursive:true});
 execFileSync('git',['clone','-q',scratch,directory]);
 const manifest=skillPackageManifestSchema.parse({schemaVersion:'maxsocial.skill-package.v1',source,entry:'SKILL.md',entrySha256:createHash('sha256').update(await readFile(join(directory,'SKILL.md'))).digest('hex'),analysis:{name:'Fixture OCR',description:'识别文字',capabilities:[{id:'ocr',description:'识别图片',inputs:['image'],outputs:['text']}],requirements:['OCR tool']},adapter:'instructions',assets:[],dependencies:[]});
 await writeFile(join(directory,'.maxsocial-package.json'),JSON.stringify(manifest));
 assert.equal((await readInstalledSkillPackage('workspace_a',source)).manifest.analysis.name,'Fixture OCR');
 assert.throws(()=>skillPackageDirectory('../escape',source));
 assert.throws(()=>skillPackageDirectory('workspace_a',{...source,id:'../escape'}));
 const cwd=join(root,'task');await mkdir(cwd);
 const task={id:'task_a',workspaceId:'workspace_a',kind:'local_cli_agent',input:{skillBundle:{skills:[{workspaceId:'workspace_a',installedPackage:{skillVersionId:'version_a',manifest}}]}}} as unknown as AgentTask;
 for(const cli of ['codex_cli','claude_cli']){
  const result=await installedTaskSkillOptions({...task,input:{...task.input,preferredProviderId:cli}},{cwd});
  assert.match(await readFile(result.agentSkill!.path,'utf8'),/Pinned entry:/);
  assert.equal(result.agentSkill!.name,'maxsocial-installed-skills');
 }
 const wrong={...task,input:{skillBundle:{skills:[{workspaceId:'workspace_other',installedPackage:{skillVersionId:'v',manifest}}]}}};
 await assert.rejects(()=>installedTaskSkillOptions(wrong,{cwd}),/another workspace/);
 await writeFile(join(directory,'SKILL.md'),'modified');
 await assert.rejects(()=>readInstalledSkillPackage('workspace_a',source),/instructions differ/);
 await writeFile(join(directory,'SKILL.md'),await readFile(join(scratch,'SKILL.md')));
 const shared=join(root,'shared-dependency');await writeFile(shared,'keep');
 await executeSkillPackage({...task,input:{skillPackage:{action:'uninstall',sources:[source]}}},{cwd});
 assert.equal(await readFile(shared,'utf8'),'keep');
 await assert.rejects(()=>readInstalledSkillPackage('workspace_a',source));
 assert.equal(installedPackageDigest({b:2,a:1}),installedPackageDigest({a:1,b:2}));
}finally{if(previous===undefined)delete process.env.MAXSOCIAL_RUNTIME_CONFIG;else process.env.MAXSOCIAL_RUNTIME_CONFIG=previous;await rm(root,{recursive:true,force:true});}
console.log('Skill package source, scope, integrity, CLI loading, cleanup and timeline checks passed.');
