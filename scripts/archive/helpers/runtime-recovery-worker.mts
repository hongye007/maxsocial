import { readFile, writeFile, appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { runRuntimeTick } from '../../../apps/runtime-cli/src/runtime-runner.js';
import { RuntimeClient } from '../../../apps/runtime-cli/src/runtime-client.js';
import { runControlledProcess } from '../../../apps/runtime-cli/src/controlled-process.js';
const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = input.artifactRoot;
await writeFile(`${input.startedMarker}.daemon`, String(process.pid));
const result = await runRuntimeTick(input.config, { client: new RuntimeClient(input.proxyUrl, 1500), providerManifest: input.providers,
  leaseHeartbeatMs: 100, executionTimeoutMs: input.mode === 'timeout' ? 600 : 30000,
  execute: async (task, options) => {
    if (input.mode === 'forbid') throw new Error('Executor must not run while recovering completed outputs.');
    await appendFile(input.counterFile, `${task.id}:${process.pid}\n`);
    if (['cancel', 'timeout', 'crash'].includes(input.mode)) {
      const childCode = "const fs=require('node:fs');const{spawn}=require('node:child_process');fs.writeFileSync(process.argv[1],String(process.pid));spawn(process.execPath,['-e',\"const fs=require('node:fs');setInterval(()=>{if(fs.existsSync(process.argv[1])){fs.writeFileSync(process.argv[2],'orphan');process.exit(0)}},50)\",process.argv[2],process.argv[3]],{stdio:'inherit'});setInterval(()=>{},1000);";
      await runControlledProcess(process.execPath, ['-e', childCode, input.startedMarker, input.releaseFlag, input.orphanMarker], { signal: options.signal, timeout: 30000 });
    }
    await runControlledProcess(process.execPath, ['-e', 'setTimeout(()=>{},700)'], { signal: options.signal });
    const output = join(options.cwd!, 'checkpoint-output'); await mkdir(output, { recursive: true });
    const path = join(output, 'final.mp4');
    // Real FFmpeg I/O on the existing P0.3 video; no paid provider or external publishing.
    await runControlledProcess('ffmpeg', ['-y', '-i', input.fixture, '-c', 'copy', '-movflags', '+faststart', path], { signal: options.signal, timeout: 30000 });
    const bytes = await readFile(path);
    return { eventMessage: 'Recovery acceptance actual FFmpeg work completed.', artifact: { kind: 'video', filename: 'final.mp4', contentType: 'video/mp4', byteSize: bytes.length, localFilePath: path,
      metadata: { production: { recipeId: 'github-trending-video', recipeVersion: '1.0.0', role: 'final_video', dryRun: false, sha256: createHash('sha256').update(bytes).digest('hex'), ...input.media } } },
      result: { dryRun: false, source: 'P0.5 controlled real FFmpeg acceptance, not a new editorial production' } };
  }
});
console.log(JSON.stringify(result));
