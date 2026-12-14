import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// Historical source evidence only. Follow-up works in the E2E use the actual recipe renderer.
export async function seedFeedbackSources(call: any, api: string, owner: any, seriesId: string, videoFile: string) {
  const bytes = await readFile(videoFile); const sha256 = createHash('sha256').update(bytes).digest('hex');
  const probe = JSON.parse((await promisify(execFile)('ffprobe', ['-v','error','-show_streams','-show_format','-of','json',videoFile])).stdout);
  const video = probe.streams.find((entry: any) => entry.codec_type === 'video');
  const channels = [];
  for (const platform of ['youtube','tiktok']) channels.push(await call('/channels', owner.token, { workspaceId: owner.workspaceId, platform, accountName: `${platform} FEEDBACK SIMULATION ONLY`, connectionMode: 'manual', publishingMode: 'manual_package' }));
  const runtime = await call('/agent-runtimes', owner.token, { workspaceId: owner.workspaceId, name: 'Historical source media importer', provider: 'local-mock', capabilities: ['mock_media_render'] });
  const sources = [];
  for (const [index,label] of ['High signal historical source','Low signal historical source','Partial handoff source excluded'].entries()) {
    const topic = await call('/topics', owner.token, { workspaceId: owner.workspaceId, title: label, angle: 'Historical local fixture; simulated observations only.', sourceType: 'manual', targetPlatforms: ['youtube','tiktok'] });
    const project = await call('/content-projects', owner.token, { workspaceId: owner.workspaceId, topicId: topic.id, seriesId, brief: 'Historical published-source fixture; media reused, no public post.' });
    const generated = await call('/content-projects/generate-variants', owner.token, { workspaceId: owner.workspaceId, projectId: project.id, platforms: ['youtube','tiktok'] });
    for (const variant of generated.variants) for (const status of ['ready_for_review','approved']) await call('/content-variant-review', owner.token, { workspaceId: owner.workspaceId, variantId: variant.id, status });
    const task = await call('/agent-tasks', owner.token, { workspaceId: owner.workspaceId, projectId: project.id, kind: 'mock_media_render', input: { source: 'Historical source fixture import; NOT a new render', sha256 } });
    const claim = await call('/runtime/tasks/claim', runtime.token, { capabilities: ['mock_media_render'] }); assert.equal(claim.task.id, task.id);
    const artifact = await call(`/runtime/tasks/${task.id}/artifacts`, runtime.token, { runId: claim.run.id, kind: 'video', filename: 'historical-final.mp4', contentType: 'video/mp4', byteSize: bytes.length, metadata: { production: { recipeId: 'github-trending-video', recipeVersion: '1.0.0', role: 'final_video', dryRun: false, sha256, width: video.width, height: video.height, duration: Number(probe.format.duration) } } });
    const upload = await fetch(`${api}/runtime/tasks/${task.id}/artifacts/${artifact.id}/content`, { method: 'PUT', headers: { authorization: `Bearer ${runtime.token}`, 'content-type':'application/octet-stream' }, body:bytes }); assert.equal(upload.status,200);
    await call(`/runtime/tasks/${task.id}/complete`, runtime.token, { runId: claim.run.id, status:'completed', result:{ reusedHistoricalRealVideo:true } });
    const base = `/workspaces/${owner.workspaceId}/content-projects/${project.id}`;
    const detail = await call(`${base}/work-detail`, owner.token);
    await call(`${base}/assets/${detail.assets[0].id}/review`, owner.token, { status:'approved',note:'Historical real media reused for simulated source evidence; never publicly sent.' });
    const packet = await call('/publish-packages', owner.token, { workspaceId:owner.workspaceId,projectId:project.id,variantIds:generated.variants.map((entry:any)=>entry.id) });assert.equal(packet.status,'ready');
    const handoff = await call(`/workspaces/${owner.workspaceId}/publish-packages/${packet.id}/manual-handoff`, owner.token, {confirmation:'PREPARE_MANUAL_HANDOFF',targets:channels.map(channel=>({platform:channel.platform,channelId:channel.id}))});
    const snapshots = [];
    for (const [jobIndex,target] of handoff.targets.entries()) {
      const route = `/workspaces/${owner.workspaceId}/publish-jobs/${target.job.id}/manual-handoff`;
      await call(route,owner.token,{confirmation:'RECORD_MANUAL_HANDOFF',action:'start',note:'SIMULATED historical handoff; no native upload.'});
      if(index===2&&jobIndex===1){await call(route,owner.token,{confirmation:'RECORD_MANUAL_HANDOFF',action:'failed',note:'SIMULATED source remains partial.',failureReason:'Intentional partial-target failure.'});continue;}
      await call(route,owner.token,{confirmation:'RECORD_MANUAL_HANDOFF',action:'published',note:'SIMULATED historical evidence; never published.',releaseUrl:`https://evidence.invalid/feedback-source/${project.id}/${target.platform}`});
      const metricPath=`/workspaces/${owner.workspaceId}/publish-jobs/${target.job.id}/metrics`;
      const observed=new Date(Date.now()-60000).toISOString();
      await call(metricPath,owner.token,{workspaceId:owner.workspaceId,publishJobId:target.job.id,impressions:100,engagements:1,snapshotAt:new Date(Date.now()-120000).toISOString(),source:'simulated_historical_manual',note:'Older cumulative observation; must not be added to the newer total.'});
      if(index===0)await call(metricPath,owner.token,{workspaceId:owner.workspaceId,publishJobId:target.job.id,impressions:1000,engagements:1,snapshotAt:observed,source:'simulated_historical_manual',note:'Earlier correction at the same observation time.'});
      snapshots.push(await call(metricPath,owner.token,{workspaceId:owner.workspaceId,publishJobId:target.job.id,impressions:1000,engagements:index===0?100:index===1?10:999,snapshotAt:observed,source:'simulated_historical_manual',note:'SIMULATED observation, not independently verified platform analytics.'}));
      await call(metricPath,owner.token,{workspaceId:owner.workspaceId,publishJobId:target.job.id,impressions:999999,engagements:999999,snapshotAt:new Date(Date.now()+86400000).toISOString(),source:'simulated_future',note:'Future-dated fixture must be excluded.'});
    }
    sources.push({project,packetId:packet.id,jobs:handoff.targets.map((target:any)=>target.job),snapshots});
  }
  await call(`/workspaces/${owner.workspaceId}/agent-runtimes/${runtime.runtime.id}/disable`,owner.token,{confirmation:'DISABLE_RUNTIME',reason:'Historical import is finished; no execution should occur.'});
  return {sources,channels};
}
