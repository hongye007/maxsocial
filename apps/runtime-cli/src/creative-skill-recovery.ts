import {cp,lstat,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {resolveArtifactDir} from './config.js';
import {readJournal} from './task-journal.js';
import type {AgentTask} from './runtime-client.js';

export function canRecoverCreativeProject(task:AgentTask,previous:AgentTask) {
  return task.kind==='render'&&previous.kind==='render'&&task.retryMode==='restart'&&task.retryOfTaskId===previous.id&&Boolean(task.inputDigest)&&task.inputDigest===previous.inputDigest
    &&task.workspaceId===previous.workspaceId&&Boolean(task.projectId)&&task.projectId===previous.projectId
    &&Boolean(task.projectRevisionId)&&task.projectRevisionId===previous.projectRevisionId
    &&Boolean(task.capabilityGrantId)&&task.capabilityGrantId===previous.capabilityGrantId
    &&Boolean(task.runtimeId)&&task.runtimeId===previous.runtimeId
    &&JSON.stringify(task.input.creativeSkill)===JSON.stringify(previous.input.creativeSkill)
    &&JSON.stringify(task.input.remotionProduction)===JSON.stringify(previous.input.remotionProduction);
}

export async function recoverCreativeProject(task:AgentTask,project:string) {
  if(!task.retryOfTaskId||!/^[a-zA-Z0-9_-]+$/.test(task.retryOfTaskId))return null;
  const journal=await readJournal(task.retryOfTaskId);
  if(!journal||!canRecoverCreativeProject(task,journal.task))return null;
  const root=join(resolveArtifactDir(),journal.task.id,'workdir');
  for(const directory of [join(resolveArtifactDir(),journal.task.id),root,join(root,'skill-film')]){
    const stat=await lstat(directory).catch(()=>null);
    if(!stat)return null;
    if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Creative recovery source must be a local task directory.');
  }
  const names=(await readdir(root).catch(()=>[])).filter(name=>/^Skill验收第[1-4]轮\.json$/.test(name)).sort().reverse();
  if(!names.length)return null;
  const info=await lstat(join(root,names[0]));
  if(!info.isFile()||info.size>1024*1024)return null;
  const review=JSON.parse(await readFile(join(root,names[0]),'utf8'));
  if(review.verdict!=='revision_required'||!Array.isArray(review.findings))return null;
  let count=0,bytes=0;
  async function copyTree(source:string,target:string) {
    if(source===join(root,'skill-film','src','reusable-assets')||source===join(root,'skill-film','src','lib'))return; // Keep locked library and verified reusable pins from the fresh template.
    const stat=await lstat(source);
    if(stat.isSymbolicLink())throw Error('Creative recovery cannot follow symbolic links.');
    if(stat.isDirectory()){
      await mkdir(target,{recursive:true});
      for(const child of await readdir(source))await copyTree(join(source,child),join(target,child));
    }else if(stat.isFile()){
      bytes+=stat.size;
      if(++count>150||stat.size>4*1024*1024||bytes>32*1024*1024)throw Error('Creative recovery source exceeds limits.');
      await cp(source,target,{force:true});
    }
  }
  await mkdir(project,{recursive:true});
  for(const name of ['src','upstream-recipes','design.md','shots.json']){
    const source=join(root,'skill-film',name);
    if(await lstat(source).catch(()=>null))await copyTree(source,join(project,name));
  }
  await writeFile(join(project,'previous-review.json'),JSON.stringify(review,null,2));
  return {sourceTaskId:journal.task.id,review};
}
