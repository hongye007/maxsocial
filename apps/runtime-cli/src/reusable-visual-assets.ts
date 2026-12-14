import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { reusableVisualPinsSchema } from '@maxsocial/shared';
import { runControlledProcess } from './controlled-process.js';
import type { AgentTask } from './runtime-client.js';
import type { RuntimeExecutionOptions } from './mock-executor.js';

export async function stageReusableVisualAssets(task:AgentTask,project:string,options:RuntimeExecutionOptions) {
  const pins=reusableVisualPinsSchema.parse(task.input.reusableVisualAssets??[]);
  if(!pins.length)return [];
  if(!options.reusableInput || !task.capabilityGrantId)throw Error('Reusable assets need a scoped approved input reader.');
  const staged=[];
  for(const pin of pins){
    const bytes=Buffer.from(await options.reusableInput(pin.bundle.versionId));
    if(bytes.length!==pin.bundle.byteSize || createHash('sha256').update(bytes).digest('hex')!==pin.bundle.sha256)throw Error('Reusable visual bundle differs from approved version.');
    const root=join(project,'src','reusable-assets',pin.versionId);await mkdir(root,{recursive:true});
    const archive=join(options.cwd!,pin.versionId+'.tar.gz');await writeFile(archive,bytes);
    // Stream only two known regular content files into newly created local files. Never unpack paths or links.
    for(const [entry,target] of [['src/ReusableScene.tsx','ReusableScene.tsx'],['asset-guide.md','asset-guide.md']] as const){
      const output=await runControlledProcess('tar',['-xOzf',archive,entry],{cwd:project,signal:options.signal,timeout:30000,maxBuffer:2*1024*1024});
      if(!output.stdout.trim())throw Error('Reusable component or guide is empty.');
      await writeFile(join(root,target),output.stdout);
    }
    staged.push({...pin,entry:`src/reusable-assets/${pin.versionId}/ReusableScene.tsx`,guide:`src/reusable-assets/${pin.versionId}/asset-guide.md`});
  }
  await writeFile(join(project,'reusable-visual-assets.json'),JSON.stringify(staged,null,2));
  await options.onEvent?.({level:'info',message:`已读取 ${pins.length} 项通过验收的视觉资产，并校验锁定版本及工程文件。`,metadata:{progress:true,category:'plan',kind:'reusable_visual_assets',status:'completed',label:'视觉资产已按版本载入'}});
  return staged;
}
