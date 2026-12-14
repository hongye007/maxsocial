import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, access, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { runControlledProcess } from './controlled-process.js';

const root = await mkdtemp(join(tmpdir(), 'process-control-'));
const started=join(root,'started'),flag=join(root,'release'),orphan=join(root,'orphan');
const command=`const fs=require('node:fs'),{spawn}=require('node:child_process');fs.writeFileSync(process.argv[1],'started');spawn(process.execPath,['-e',"const fs=require('node:fs');setInterval(()=>{if(fs.existsSync(process.argv[1]))fs.writeFileSync(process.argv[2],'orphan')},50)",process.argv[2],process.argv[3]],{stdio:'inherit',detached:true});setInterval(()=>{},1000)`;
const exists=(path:string)=>access(path).then(()=>true).catch(()=>false);
async function waitStarted(){for(let i=0;i<100;i++){if(await exists(started))return;await new Promise((r)=>setTimeout(r,30));}throw new Error('Process did not start');}
try {
 const streamed: string[] = [];
 const output = await runControlledProcess(process.execPath, ['-e', 'process.stdout.write("Rendered 12/30");process.stderr.write("diagnostic")'], { onOutput: (text, stream) => streamed.push(stream + ':' + text) });
 assert.equal(output.stdout, 'Rendered 12/30'); assert(streamed.some(text => text === 'stdout:Rendered 12/30')); assert(streamed.some(text => text === 'stderr:diagnostic'));
 const controller=new AbortController();
 const running=runControlledProcess(process.execPath,['-e',command,started,flag,orphan],{signal:controller.signal});
 const rejection=assert.rejects(running,/cancel/);
 await waitStarted();controller.abort(new Error('cancel'));await rejection;
 await writeFile(flag,'go');await new Promise((r)=>setTimeout(r,200));assert.equal(await exists(orphan),false);
 await rm(started,{force:true});await rm(flag,{force:true});
 const loader=createRequire(import.meta.url).resolve('tsx');
 const code=`import {runControlledProcess} from ${JSON.stringify(new URL('./controlled-process.ts',import.meta.url).href)};await runControlledProcess(process.execPath,${JSON.stringify(['-e',command,started,flag,orphan])});`;
 const parent=spawn(process.execPath,['--import',loader,'--input-type=module','-e',code],{stdio:'ignore'});
 await waitStarted();const exited=new Promise((resolve)=>parent.once('exit',resolve));parent.kill('SIGKILL');await exited;
 await new Promise((r)=>setTimeout(r,500));await writeFile(flag,'go');await new Promise((r)=>setTimeout(r,200));assert.equal(await exists(orphan),false,'daemon crash must not leave a live command group');
 await assert.rejects(runControlledProcess(process.execPath,['-e','setInterval(()=>{},1000)'],{timeout:100}),/timed out/);
} finally {await rm(root,{recursive:true,force:true});}
console.log('process cancellation, timeout and daemon-crash guard tests passed');
