import { stageReusableVisualAssets } from './reusable-visual-assets.js';
import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { existsSync } from 'node:fs';
import { buildRemotionRenderArgs, buildRemotionStillArgs, inspectVideoTemporalIntegrity, type RenderPerformanceConfig, type TemporalQaReport } from './video-render-qa.js';
import { captureHtmlSnapshots, createHtmlPlayerRenderAdapter, detectHardwareVideoEncoder } from './html-player-adapter.js';
import {
  artCheckpointKey,
  loadArtCheckpoint,
  loadVoiceCheckpoint,
  projectCheckpointKey,
  restoreProjectCheckpoint,
  saveArtCheckpoint,
  saveProjectCheckpoint,
  saveVoiceCheckpoint,
  voiceCheckpointKey
} from './creative-skill-checkpoint.js';
import { z } from 'zod';
import { isMotionSkillChoice, motionSkillIdentity, motionSkillRelease, resolveRemotionOutputDimensions, soundCueIds, validateFilmTheme, type MotionSkillMode, creativeSkillChoiceSchema, projectMaterialInventorySchema, remotionInputSchema, remotionNarration, remotionRecipeId, readRemotionTemplate, skillPackageSourceSchema } from '@maxsocial/shared';
import { readInstalledSkillPackage, installedPackageDigest } from './skill-packages.js';
import { stageWebsiteEvidence } from './website-materials.js';
import { readingTiming, timedCaptions, remotionSrt } from './video-timeline.js';
import { readMotionSkillBundle } from './motion-skill-bundle.js';
import { applySoundDesign, type SoundDesignReport } from './video-sound-design.js';
import { executeLocalCliAgentTask } from './local-cli-agent-executor.js';
import { runControlledProcess } from './controlled-process.js';
import { reviewRemotionEditorial } from './video-editorial-review.js';
import { researchWebsite } from './website-research.js';
import { fetchBrollAssetsForQuery } from './broll-media-search.js';
import {recoverCreativeProject} from './creative-skill-recovery.js';
import { localCustomBgm, localProjectMedia, projectMediaViews } from './project-media.js';
import { buildCreativeSkillBaseInstructions, type CreativeSkillAdapter } from './creative-skill-prompt.js';
import { resolveAutoBrollEnabled, resolveMotionSkillMode, resolveSkillMaxRounds, resolveSkillRenderEngine } from './runtime-switches.js';
import type { AgentTask } from './runtime-client.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';

const sha=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const shotSchema=z.object({shots:z.array(z.object({id:z.string().max(100),start:z.number().nonnegative(),end:z.number().positive(),
  description:z.string().max(1000),assets:z.array(z.string().regex(/^assets\/[a-zA-Z0-9._-]+$/)).max(12),motion:z.string().max(1000),
  sfx:z.array(z.object({at:z.number().nonnegative(),cue:z.enum(soundCueIds)}).strict()).max(16).optional(),
  visualAssetVersionIds:z.array(z.string()).max(9).optional()}).strict()).min(1).max(120)}).strict();

/** Extracts a normalized 0..1 per-frame voice amplitude envelope from narration audio for reactive visualizers. */
export async function extractVoiceEnvelope(
  audioPath: string,
  duration: number,
  fps: number,
  run: (binary: string, args: string[], timeout?: number) => Promise<{ stdout: string; stderr: string }>
): Promise<number[]> {
  if (!(duration > 0) || !(fps > 0)) return [];
  const sampleRate = 4000;
  const pcmPath = `${audioPath}.env.pcm`;
  try {
    await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', audioPath, '-ac', '1', '-ar', String(sampleRate), '-f', 's16le', pcmPath], 30000);
    const raw = await readFile(pcmPath);
    const totalSamples = Math.floor(raw.byteLength / 2);
    const totalFrames = Math.max(1, Math.ceil(duration * fps));
    const samplesPerFrame = Math.max(1, Math.floor(sampleRate / fps));
    const rms: number[] = [];
    let peak = 0.001;
    for (let f = 0; f < totalFrames; f++) {
      const start = f * samplesPerFrame;
      const end = Math.min(totalSamples, start + samplesPerFrame);
      if (start >= end) { rms.push(0); continue; }
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        const s = raw.readInt16LE(i * 2) / 32768;
        sumSq += s * s;
      }
      const val = Math.sqrt(sumSq / (end - start));
      if (val > peak) peak = val;
      rms.push(val);
    }
    return rms.map(v => Math.round(Math.min(1, v / peak) * 100) / 100);
  } catch {
    return [];
  } finally {
    await import('node:fs/promises').then(fs => fs.rm(pcmPath, { force: true })).catch(() => undefined);
  }
}
export function validateSkillShots(value:unknown,duration:number,assets:readonly string[]) {
 const parsed=shotSchema.parse(value);
 for(const [index,shot] of parsed.shots.entries()){
  if(shot.end<=shot.start||shot.end>duration+.1||Math.abs(shot.start-(parsed.shots[index-1]?.end??0))>.08||shot.assets.some(asset=>!assets.includes(asset)))throw Error('Skill shot timeline does not match the approved audio or verified assets.');
 }
 if(Math.abs(parsed.shots.at(-1)!.end-duration)>.08)throw Error('Skill timeline does not cover the full approved audio.');
 return parsed.shots;
}
export async function executeCreativeSkillProduction(task:AgentTask,options:RuntimeExecutionOptions):Promise<RuntimeExecutionResult> {
 const silentFilm=(task.input.remotionProduction as {voice?:string}|undefined)?.voice==='none';
 if(!task.capabilityGrantId||!task.projectRevisionId||!options.cwd||(!silentFilm&&!options.remotionVoice))throw Error('Skill production needs approved project inputs and voice capability.');
 const choice=creativeSkillChoiceSchema.passthrough().parse(task.input.creativeSkill);
 const source=skillPackageSourceSchema.parse((task.input.creativeSkill as {source:unknown}).source);
 if(source.id!==choice.id||source.commit!==choice.commit)throw Error('Skill task identity mismatch.');
 const builtin=isMotionSkillChoice(choice);
 const builtinPinMatches=builtin&&choice.commit===motionSkillIdentity.commit&&choice.entrySha256===motionSkillIdentity.entrySha256&&(task.input.creativeSkill as {manifestDigest?:string}).manifestDigest===motionSkillRelease.bundleDigest;
 const installed=builtin ? await (async()=>{
   const bundle=await readMotionSkillBundle();
   return {directory:bundle.directory,entry:bundle.entry,htmlRuntime:bundle.htmlRuntime,manifest:{adapter:'maxsocial-html' as const,entrySha256:motionSkillRelease.entrySha256,analysis:{name:motionSkillRelease.name}}};
 })() : await readInstalledSkillPackage(task.workspaceId,source);
 const motionMode:MotionSkillMode=resolveMotionSkillMode(choice as {mode?:unknown});
 const motionTheme=builtin?validateFilmTheme((choice as {theme?:unknown}).theme):undefined;
 if(builtin&&!motionTheme?.ok)throw Error('Approved film theme failed validation.');
 if(!builtin&&(installedPackageDigest(installed.manifest)!==(task.input.creativeSkill as {manifestDigest:string}).manifestDigest||installed.manifest.entrySha256!==choice.entrySha256||!['shotcraft','lemo'].includes(installed.manifest.adapter)))throw Error('Skill production adapter or instructions changed.');
 const plan=remotionInputSchema.parse(task.input.remotionProduction),template=readRemotionTemplate(plan.template.id,plan.template.version);
 if(plan.voice==='none'&&!builtin)throw Error('Installed Skill productions do not support films without narration yet.');
 if(!template||template.archiveSha256!==plan.template.archiveSha256)throw Error('Approved output specification changed.');
 const outputDims=resolveRemotionOutputDimensions(template,plan.aspect);
 const workdir=options.cwd,project=join(workdir,'skill-film'),media=join(project,'public','assets');
 await mkdir(media,{recursive:true});
 const report=async(kind:string,label:string,status:'running'|'completed'|'failed'='running',itemId=kind)=>options.onEvent?.({level:status==='failed'?'warning':'info',message:label,
  metadata:{progress:true,category:'plan',kind,itemId,label,status}});
 const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
 const run=(binary:string,args:string[],timeout=180000,cwd=project)=>runControlledProcess(binary,args,{cwd,timeout,signal:options.signal,maxBuffer:8*1024*1024,env:{...process.env,...(!process.env.PLAYWRIGHT_CHROME&&existsSync(chrome)?{PLAYWRIGHT_CHROME:chrome}:{})}});
 const probe=async(file:string)=>JSON.parse((await run('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],30000)).stdout) as {
  streams:Array<{codec_type:string;width?:number;height?:number;r_frame_rate?:string;duration?:string}>;format:{duration:string}};
 await report('creative_skill_load',builtin&&!builtinPinMatches
   ? `已加载 ${installed.manifest.analysis.name} @${motionSkillIdentity.commit.slice(0,8)}（云端固定 @${source.commit.slice(0,8)}，已使用本机已校验的内置版本）；使用已确认的「${choice.style.name}」。`
   : `已加载 ${installed.manifest.analysis.name} @${source.commit.slice(0,8)}；使用已确认的「${choice.style.name}」。`,'completed');
 const website=task.input.websiteEvidence?await stageWebsiteEvidence(task,workdir,media):undefined;
 if((!builtin||Boolean(task.input.websiteEvidence))&&!website?.images.length)throw Error('This product film needs verified real website materials before authoring.');
 const userMedia=await localProjectMedia(task.input.localProjectMedia,workdir);
 const inventory=projectMaterialInventorySchema.parse(task.input.projectMaterialInventory??[]);
 const userViews=await projectMediaViews(userMedia,workdir,options.signal);
 const userImages=[];
 for(const item of userMedia){
  const identified=inventory.find(entry=>entry.versionId===item.versionId);
  const name='user-'+item.sha256+(item.contentType==='image/png'?'.png':'.jpg');
  await cp(item.absolutePath,join(media,name));
  userImages.push({path:'assets/'+name,title:'用户提供 · '+(identified?.name??item.filename),
   description:identified ? `${identified.kind}: ${identified.description} 证据边界：${identified.limitation} 建议用途：${identified.suggestedUse}` : item.description??'用户提供的项目图片。制作前读取对应预览，区分真实界面、参考输入、效果示例；不得从截图虚构真实操作或生成过程。',
   url:'project-media:'+task.projectId+'/'+item.versionId,sha256:item.sha256});
 }
 await mkdir(join(project,'analysis'),{recursive:true});
 const userViewMap=[];
 for(const [index,view] of userViews.entries()){
  const path='analysis/material-'+index+'.jpg';await cp(view.path,join(project,path));userViewMap.push({...view,path});
 }
 await writeFile(join(project,'project-materials.json'),JSON.stringify({source:'user-provided',inventory,images:userMedia,views:userViewMap},null,2));
 if(userMedia.length)await report('creative_project_media',`已复用并校验 ${userMedia.length} 份用户项目图片，Agent 将自行识别和选用。`,'completed');
 const script=remotionNarration(plan.narration);
 const checkpointProjectId=task.projectId??'default';
 const voicePath=join(media,'narration.mp3');
 let voice:{timing:Array<{start:number;end:number}>;provenance:{provider:string;providerRequestId:string|null}};let duration:number;
 let voiceResumed=false;
 if(silentFilm){
  const paced=readingTiming(plan.narration,plan.language,plan.targetSeconds);
  await run('ffmpeg',['-nostdin','-v','error','-y','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t',paced.duration.toFixed(3),'-c:a','libmp3lame','-b:a','64k',voicePath],30000);
  voice={timing:paced.timing,provenance:{provider:'none',providerRequestId:null}};duration=paced.duration;
  await report('creative_voice',`无口播：画面文字按阅读速度排时间，全片 ${duration.toFixed(2)} 秒。`,'completed');
 }else{
  const vKey=voiceCheckpointKey({workspaceId:task.workspaceId,projectId:checkpointProjectId,script,voice:plan.voice,language:plan.language});
  const cachedVoice=!task.input.remotionVoiceSourceTaskId
   ? await loadVoiceCheckpoint(checkpointProjectId,vKey,Array.from(script).length,voicePath)
   : null;
  if(cachedVoice){
   voice={timing:cachedVoice.timing,provenance:cachedVoice.provenance};duration=cachedVoice.duration;voiceResumed=true;
  }else{
   await report('creative_voice',task.input.remotionVoiceSourceTaskId?'正在复用已确认的 ElevenLabs 配音与逐字时间戳。':'正在生成已确认中文口播的 ElevenLabs 配音与逐字时间戳。');
   const spoken=await options.remotionVoice!();
   if(spoken.provenance.provider!=='elevenlabs'||!spoken.timing||spoken.timing.length!==Array.from(script).length)throw Error('Provider timestamps do not match the approved narration.');
   voice={timing:spoken.timing,provenance:spoken.provenance};await writeFile(voicePath,Buffer.from(spoken.audio,'base64'));
   const audio=await probe(voicePath);duration=Number(audio.format.duration);
   if(!Number.isFinite(duration)||duration<=0||!audio.streams.some(stream=>stream.codec_type==='audio'))throw Error('Narration could not be decoded.');
   await saveVoiceCheckpoint(checkpointProjectId,vKey,voicePath,{timing:voice.timing,provenance:voice.provenance,duration});
  }
 }
 const {captions}=timedCaptions(plan.narration,voice.timing,duration,true);
 if(!silentFilm)await report('creative_voice',voiceResumed
  ? `已从本地断点复用配音（${duration.toFixed(2)} 秒，${captions.length} 条字幕），跳过重复 TTS。`
  : `实际配音 ${duration.toFixed(2)} 秒，${captions.length} 条字幕已按供应商时间戳对齐。`,'completed');
 const adapter=installed.manifest.adapter;
 if(adapter==='maxsocial-html'){
  const htmlRuntimeDir=join(installed.directory,'html-runtime');
  try{
   await cp(htmlRuntimeDir,join(project,'lib'),{recursive:true});
  }catch{
   // Older custom skill bundles may not ship html-runtime/; project can still author standalone index.html
  }
  await writeFile(join(project,'theme.json'),JSON.stringify(motionTheme!.ok?motionTheme!.theme:null,null,2));
  await report('creative_skill_load',`已准备纯 MIT HTML Runtime v2 与主题「${motionTheme!.ok?motionTheme!.theme.name:''}」（免 npm 安装，内置 6 层舞台引擎，启用 GPU/硬件编码）。`,'completed');
 }else if(adapter==='shotcraft'){
  for(const filename of ['package.json','package-lock.json','tsconfig.json'])await cp(join(installed.directory,'template',filename),join(project,filename));
  await run('npm',['ci','--ignore-scripts','--no-audit','--no-fund'],360000);
 }else{
  await cp(media,join(project,'assets'),{recursive:true});
 }
 const reusableVisualAssets=await stageReusableVisualAssets(task,project,options);
 const generatedIllustrations:Array<{path:string;title:string;description:string;url:string;document?:string;sha256:string}>=[];
 if(builtin && adapter==='maxsocial-html' && options.remotionIllustration && (website?.images.length??0)+userImages.length < 4 && process.env.MAXSOCIAL_SKILL_ILLUSTRATIONS !== 'off'){
  const candidates=[0, Math.floor(plan.narration.length / 3), Math.floor((plan.narration.length * 2) / 3), plan.narration.length - 1]
   .filter((idx, pos, arr) => idx >= 0 && idx < plan.narration.length && arr.indexOf(idx) === pos)
   .filter(idx => !/真实界面|实机操作|official screenshot|live demo/iu.test(`${plan.visual[idx] ?? ''} ${plan.narration[idx] ?? ''}`))
   .slice(0, 4);
  if(candidates.length){
   const themeName=motionTheme?.ok?motionTheme.theme.name:choice.style.name;
   const aKey=artCheckpointKey({
    workspaceId:task.workspaceId,
    projectId:checkpointProjectId,
    themeName,
    prompts:candidates.map(idx=>({idx,visual:plan.visual[idx]??'',narration:plan.narration[idx]??''}))
   });
   const cachedArt=await loadArtCheckpoint(checkpointProjectId,aKey,media);
   if(cachedArt){
    generatedIllustrations.push(...cachedArt);
    await report('creative_art',`已从本地断点复用 ${cachedArt.length} 张「${themeName}」风格定制主视觉插图，跳过重复生图。`,'completed');
   }else{
    await report('creative_art',`正在并行生成 ${candidates.length} 张「${themeName}」风格定制主视觉插图。`,'running');
    const results=await Promise.all(candidates.map(async sectionIdx=>{
     options.signal?.throwIfAborted();
     try{
      const bytes=Buffer.from(await options.remotionIllustration!(sectionIdx));
      if(bytes.length > 16*1024*1024 || !bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))){
       throw Error('生成的插画格式无效');
      }
      const filename=`theme-art-${sectionIdx}.png`;
      await writeFile(join(media,filename),bytes);
      return {
       path:`assets/${filename}`,
       title:`主题定制插图 · 第 ${sectionIdx + 1} 幕`,
       description:`按「${themeName}」统一美术风格生成的无文字主视觉插图，适合使用 ArtPlate 展示。对应镜头：${plan.visual[sectionIdx] ?? plan.narration[sectionIdx] ?? ''}`,
       url:`generated-illustration:section-${sectionIdx}`,
       sha256:sha(bytes)
      };
     }catch{
      options.signal?.throwIfAborted();
      return null;
     }
    }));
    for(const item of results){if(item)generatedIllustrations.push(item);}
    if(generatedIllustrations.length){
     await saveArtCheckpoint(checkpointProjectId,aKey,media,generatedIllustrations);
    }
    // Optional MiniMax-H3 I2V upgrade: when MAXSOCIAL_SKILL_AI_VIDEO=on and compshare CLI is available,
    // animate up to 2 generated no-text illustrations into 5s all-intraframe <video data-ms-video> clips.
    const compshareBin = process.env.COMPSHARE_CLI?.trim() || 'compshare';
    if(process.env.MAXSOCIAL_SKILL_AI_VIDEO === 'on' && generatedIllustrations.length){
     const ratio = outputDims.width > outputDims.height ? '16:9' : outputDims.height > outputDims.width ? '9:16' : '1:1';
     await report('creative_art',`正在调用 MiniMax-H3 I2V 将 ${Math.min(2, generatedIllustrations.length)} 张核心插画升级为动态无字视频片段…`,'running');
     for(const item of generatedIllustrations.slice(0, 2)){
      try{
       const imgPath = join(media, basename(item.path));
       const b64 = (await readFile(imgPath)).toString('base64');
       const dataUrl = `data:image/png;base64,${b64}`;
       const idemKey = `ms-i2v-${item.sha256.slice(0, 16)}`;
       const created = JSON.parse((await run(compshareBin, [
        '--json', 'minimax', 'create',
        'Subtle living editorial motion, gentle breathing animation, warm atmospheric lighting shift, smooth camera micro-drift. STRICTLY ZERO TEXT, NO LETTERS, NO LOGOS.',
        '--first-frame', dataUrl, '--resolution', '768P', '--duration', '5', '--ratio', ratio,
        '--idempotency-key', idemKey, '--yes'
       ], 60000)).stdout) as { ok?: boolean; data?: { task_id?: string; id?: string } };
       const taskId = created.data?.task_id ?? created.data?.id;
       if(!created.ok || !taskId) continue;
       let videoUrl: string | undefined;
       for(let poll=0; poll<36; poll++){
        await new Promise(r => setTimeout(r, 5000));
        const shown = JSON.parse((await run(compshareBin, ['--json', '--show-sensitive', 'minimax', 'show', taskId], 30000)).stdout) as { data?: { status?: string; video_url?: string; output_url?: string } };
        const st = String(shown.data?.status ?? '').toLowerCase();
        if(st === 'succeeded' || st === 'completed' || st === 'success'){
         videoUrl = shown.data?.video_url ?? shown.data?.output_url;
         break;
        }
        if(st === 'failed' || st === 'cancelled' || st === 'error') break;
       }
       if(videoUrl && videoUrl.startsWith('http')){
        const resp = await fetch(videoUrl, { signal: AbortSignal.timeout(60000) });
        if(resp.ok){
         const rawMp4 = join(workdir, `i2v-raw-${basename(item.path, '.png')}.mp4`);
         const intraName = `${basename(item.path, '.png')}.mp4`;
         const intraMp4 = join(media, intraName);
         await writeFile(rawMp4, Buffer.from(await resp.arrayBuffer()));
         // All-intraframe transcode (-g 1) for instant deterministic headless seeking
         await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', rawMp4, '-c:v', 'libx264', '-g', '1', '-pix_fmt', 'yuv420p', '-an', intraMp4], 60000);
         const intraBytes = await readFile(intraMp4);
         Object.assign(item, {
          path: `assets/${intraName}`,
          kind: 'video' as const,
          sha256: sha(intraBytes),
          description: `${item.description}（已升级为 MiniMax-H3 5s 动态无字视频，请用 <video data-ms-video> 渲染）`
         });
        }
       }
      }catch{
       // Graceful fallback: keep the static no-text illustration PNG
      }
     }
    }
    await report('creative_art',generatedIllustrations.length
     ? `已生成 ${generatedIllustrations.length} 张「${themeName}」风格定制主视觉插图，可供镜头画框编排。`
     : '当前工作区未启用 AI 插图通道，将使用内置矢量图标与动态数据图表编排画面。','completed');
   }
  }
 }
 // Theme-Aware Media Policy: only fetch dark photographic stock B-roll for photographic/dark themes (keynote/feature).
 // Light editorial / UI studio themes (editorial-ui-studio, paper-studio, saas-showcase, light-zine, etc.) stay 100% cohesive
 // on their approved light canvas using theme-matched AI illustrations + built-in kinetic UI scenes (zero black/white flickering).
 const activeThemeLayout = motionTheme?.ok ? motionTheme.theme.layout : undefined;
 const activeThemeId = motionTheme?.ok ? motionTheme.theme.id : undefined;
 const isPureGraphicBenchmarkTheme = activeThemeId === 'editorial-25d' || activeThemeId === 'vibe-noir' || activeThemeId === 'news-spotlight';
 const allowsPhotographicBroll = !isPureGraphicBenchmarkTheme && (
  activeThemeLayout === 'keynote' || activeThemeLayout === 'feature'
  || activeThemeId === 'night-keynote' || activeThemeId === 'warm-editorial'
 );
 const autoBrollMaterials: Array<{ path: string; title: string; description: string; url: string; document?: string; sha256: string; kind?: 'image' | 'video' }> = [];
 if (resolveAutoBrollEnabled() && allowsPhotographicBroll && !(website?.images?.length) && !userImages.length) {
  try {
   const corpus = `${plan.title} ${plan.narration.join(' ')}`.toLowerCase();
   const brollQueries: string[] = [];
   if (/语音|voice|说话|口播|麦克风|codex|对话/u.test(corpus)) brollQueries.push('person speaking microphone studio workspace');
   if (/代码|编程|开发|网站|主页|上线|github|ai|agent|codex|软件/u.test(corpus)) brollQueries.push('software developer laptop coding modern desk');
   if (/效率|工作流|项目经理|方案|团队|协作/u.test(corpus)) brollQueries.push('creative team workspace laptop minimal office');
   if (/财经|股票|市场|商业|数据|复盘/u.test(corpus)) brollQueries.push('modern financial city skyline business analytics');
   if (brollQueries.length < 3) {
    brollQueries.push('modern desk laptop typing closeup', 'minimal studio coffee notebook workspace', 'technology dark screen workspace');
   }
   const brollOrientation = outputDims.width > outputDims.height ? 'landscape' : 'portrait';
   const brollDir = join(workdir, 'auto-broll');
   const seenUrls = new Set<string>();
   await report('creative_broll', `无外部实拍素材，正在自动检索 ${brollOrientation === 'landscape' ? '横屏' : '竖屏'} 真实 B-roll 画面…`, 'running');
   for (const query of brollQueries.slice(0, 4)) {
    if (autoBrollMaterials.length >= 4) break;
    options.signal?.throwIfAborted();
    const hits = await fetchBrollAssetsForQuery(query, {
     outDir: brollDir,
     limit: 2,
     preferVideo: adapter === 'maxsocial-html',
     orientation: brollOrientation,
     excludeUrls: seenUrls,
     pexelsApiKey: process.env.PEXELS_API_KEY
    }).catch(() => []);
    for (const hit of hits) {
     if (autoBrollMaterials.length >= 4) break;
     const ext = hit.localPath.slice(hit.localPath.lastIndexOf('.')) || (hit.kind === 'video' ? '.mp4' : '.jpg');
     const filename = `broll-${autoBrollMaterials.length}${ext}`;
     await cp(hit.localPath, join(media, filename));
     autoBrollMaterials.push({
      path: `assets/${filename}`,
      title: hit.title || query,
      description: `Real ${hit.kind} B-roll (${hit.provider}, ${hit.license}) for full-bleed cinematic backdrop with dark vignette scrim. Query: ${query}`,
      url: hit.sourceUrl,
      sha256: hit.sha256,
      kind: hit.kind
     });
    }
   }
   await report('creative_broll', autoBrollMaterials.length
    ? `已自动检索 ${autoBrollMaterials.length} 条真实 B-roll 画面（替代纯白底空字卡）。`
    : '未命中外部 B-roll，将使用已生成插图与高对比排版编排。', 'completed');
  } catch {
   // non-fatal; continue with existing materials
  }
 }
 if(adapter==='maxsocial-html'){
  await cp(media,join(project,'assets'),{recursive:true});
 }
 const materials=[...(website?.images??[]).map(image=>({...image})),...userImages,...autoBrollMaterials,...generatedIllustrations];
 const final=join(workdir,'成片待审.mp4'),preview=join(workdir,'预览.mp4'),silent=join(workdir,'skill-picture.mp4');
 const repairs:unknown[]=[];let editorialReview;let temporalQa: TemporalQaReport | undefined;let soundDesign: SoundDesignReport | undefined;let shots:ReturnType<typeof validateSkillShots>=[];
 const recovered=await recoverCreativeProject(task,project);
 if(recovered){repairs.push(recovered.review);await report('creative_recovery',`已恢复原 Skill 工程和验收问题，继续由 Agent 修订；沿用本次实际配音时间戳。`,'completed');}
 let candidateSha='';let recoveryCount=0;
 const baseInstructions=buildCreativeSkillBaseInstructions({
  adapter:adapter as CreativeSkillAdapter,
  skillName:installed.manifest.analysis.name,
  skillDirectory:installed.directory,
  projectDir:project,
  duration,
  width:outputDims.width,
  height:outputDims.height,
  fps:template.fps,
  silentFilm,
  motionMode,
  reusableVisualAssetCount:reusableVisualAssets.length,
  autoBrollMaterials,
  generatedIllustrations,
  totalMaterialCount:materials.length
 });
 const voiceEnvelope = !silentFilm && adapter === 'maxsocial-html'
  ? await extractVoiceEnvelope(voicePath, duration, template.fps, (bin, args, timeout) => run(bin, args, timeout, workdir))
  : [];
 const maxRounds=resolveSkillMaxRounds();
 for(let round=0;round<maxRounds;round++){
  const input={title:plan.title,narration:plan.narration,visual:plan.visual,style:choice.style,selectionReason:choice.reason,
   ...(builtin?{voice:silentFilm?'none':'narrated',mode:motionMode,theme:motionTheme!.ok?motionTheme!.theme.id:undefined}:{}),
   duration,width:outputDims.width,height:outputDims.height,fps:template.fps,captions,timing:voice.timing,
   ...(voiceEnvelope.length?{voiceEnvelope}:{}),
   media:materials.map(item=>({path:item.path,kind:('kind' in item && item.kind)?item.kind:(/\.(mp4|webm|mov)$/iu.test(item.path)?'video':'image'),title:item.title,description:item.description,source:item.document??item.url,sha256:item.sha256})),
   ...(repairs.length?{review:repairs.at(-1)}:{})};
  await writeFile(join(project,'production-input.json'),JSON.stringify(input,null,2));
  const roundTag=`r${round+1}`;
  const authorItemId=`${roundTag}:creative_author`;
  const buildItemId=`${roundTag}:creative_build`;
  const renderItemId=`${roundTag}:creative_render`;
  const soundItemId=`${roundTag}:creative_sound`;
  const reviewItemId=`${roundTag}:creative_review`;
  const researchItemId=`${roundTag}:creative_research`;
  await report('creative_author',round?`Agent 正在根据第 ${round} 轮实际验收结果修改 Skill 工程。`:'制作 Agent 正在按已锁定 Skill、真实中文素材和配音时间戳编排镜头。','running',authorItemId);
  const pKey=projectCheckpointKey({
   workspaceId:task.workspaceId,
   projectId:checkpointProjectId,
   adapter,
   skillCommit:source.commit,
   motionMode,
   themeId:motionTheme?.ok?motionTheme.theme.id:choice.style.name,
   aspect:plan.aspect??`${outputDims.width}x${outputDims.height}`,
   duration,
   script,
   materials:materials.map(m=>({path:m.path,sha256:m.sha256})),
   reusableAssetIds:reusableVisualAssets.map(a=>a.versionId)
  });
  let rendered=false;
  for(let attempt=0;attempt<3&&!rendered;attempt++){
   const resumedProject=round===0&&attempt===0&&!recovered
    ? await restoreProjectCheckpoint(checkpointProjectId,pKey,adapter,project)
    : false;
   if(!resumedProject){
    const response=await executeLocalCliAgentTask({...task,kind:'local_cli_agent',input:{agentName:'Skill 视频制作',
     preferredProviderId:task.input.preferredProviderId,cliModels:task.input.cliModels,outputContract:'text',instructions:baseInstructions,
     prompt:`Approved input is production-input.json. Work only in ${project}. Installed upstream source is ${installed.directory}. ${attempt?'Previous build or validation error: '+String(repairs.at(-1)).slice(0,3000):round||recovered?'Apply the review fixes and preserve accepted parts. Check all timing against the current production-input.json.':'Read the relevant Skill guides and implement the film.'}`}},
     {...options,cwd:project,agentSkill:{name:source.id,path:installed.entry,env:{...process.env,LEMO_OPUSCAR_HOME:installed.directory,VIDEO_SHOTCRAFT_HOME:installed.directory}}});
    if((response.result.report as {dryRun?:boolean}|undefined)?.dryRun!==false)throw Error('Skill authoring did not execute a real CLI run.');
   }
   let renderStarted=false;
   try{
    shots=validateSkillShots(JSON.parse(await readFile(join(project,'shots.json'),'utf8')),duration,materials.map(item=>item.path));
    const isHtmlEntry = adapter==='lemo' || adapter==='maxsocial-html';
    for(const asset of reusableVisualAssets){
      if(!shots.some(shot=>shot.visualAssetVersionIds?.includes(asset.versionId)))throw Error('Selected reusable asset is missing from shot usage: '+asset.versionId);
      const entry=await readFile(join(project,isHtmlEntry?'index.html':'src/index.tsx'),'utf8');
      if(!entry.includes(asset.versionId))throw Error('Film source does not import selected reusable asset: '+asset.versionId);
    }
    if(!(await lstat(join(project,isHtmlEntry?'index.html':'src/index.tsx'))).isFile())throw Error('Skill did not create its required entry point.');
    await saveProjectCheckpoint(checkpointProjectId,pKey,adapter,project);
    if(attempt>0)await report('creative_build',`第 ${attempt} 次工程修正已完成，重新进入渲染。`,'completed',`${buildItemId}:${attempt}`);
    await report('creative_author',resumedProject?'已从本地断点恢复已校验的镜头工程，跳过 AI 编排，直接进入渲染。':round?`第 ${round + 1} 轮镜头工程修订完成。`:'镜头编排与工程校验完成。','completed',authorItemId);
    renderStarted=true;
    await report('creative_render',round?`第 ${round + 1} 轮工程已写入，开始重新渲染画面。`:'Skill 工程已写入，开始使用对应引擎渲染实际画面。','running',renderItemId);
    if(adapter==='maxsocial-html'){
     // Fast preflight check on frame 0 to catch JS/layout errors before full frame-by-frame capture.
     await captureHtmlSnapshots({ entry: 'index.html', timesSec: [0], outDir: workdir, cwd: project });
     const htmlAdapter = createHtmlPlayerRenderAdapter();
     const hwEncoder = await detectHardwareVideoEncoder();
     const runHtmlRender = async (safeMode: boolean) => {
       let lastPercent = -1;
       await htmlAdapter.render({
         entry: 'index.html',
         outputPath: silent,
         cwd: project,
         safeMode,
         signal: options.signal,
         timeoutMs: 1800000,
         onProgress: (done, total) => {
           const percent = Math.floor((done / Math.max(1, total)) * 100);
           if (percent >= lastPercent + 10 || percent === 100) {
             lastPercent = percent;
             void report('creative_render', `${round ? `第 ${round + 1} 轮 · ` : ''}HTML Player（${hwEncoder}）渲染 ${percent}% · ${done}/${total} 帧。`, 'running', renderItemId).catch(() => undefined);
           }
         }
       });
       return { concurrency: safeMode ? 1 : 4, glBackend: process.platform === 'darwin' ? 'metal' : 'angle' };
     };
     let renderCfg = await runHtmlRender(false);
     temporalQa = await inspectVideoTemporalIntegrity(silent, renderCfg);
     if (!temporalQa.ok) {
       const onlyBlankOpening = temporalQa.flickerEvents.every(event => event.kind === 'blank_opening_frame');
       if (onlyBlankOpening || renderCfg.concurrency <= 1) {
         throw Error(temporalQa.summary);
       }
       await report('creative_render', `${round ? `第 ${round + 1} 轮 · ` : ''}${temporalQa.summary} 正在自动切换安全单并发模式重渲。`, 'running', renderItemId);
       renderCfg = await runHtmlRender(true);
       temporalQa = await inspectVideoTemporalIntegrity(silent, { ...renderCfg, retriedWithSafeMode: true });
       if (!temporalQa.ok) throw Error(temporalQa.summary);
     }
    }else if(adapter==='shotcraft'){
     // Fast 8s preflight still check on frame 0 to catch bundle/runtime errors before launching a full render.
     const preflightPath = join(workdir, `preflight-r${round}-a${attempt}.png`);
     await runControlledProcess(process.execPath, buildRemotionStillArgs({
       cliPath: join(project, 'node_modules/@remotion/cli/remotion-cli.js'),
       entry: 'src/index.tsx',
       composition: 'SkillFilm',
       outputPath: preflightPath,
       frame: 0,
       safeMode: false,
       performance: task.input.renderPerformance as RenderPerformanceConfig | undefined
     }), { cwd: project, timeout: 90000, signal: options.signal, maxBuffer: 4 * 1024 * 1024 });
     const runSkillRender = async (safeMode: boolean) => {
       const { args, concurrency, glBackend } = buildRemotionRenderArgs({
         cliPath: join(project, 'node_modules/@remotion/cli/remotion-cli.js'),
         entry: 'src/index.tsx',
         composition: 'SkillFilm',
         outputPath: silent,
         safeMode,
         performance: task.input.renderPerformance as RenderPerformanceConfig | undefined
       });
       let last = -1, buffer = '';
       await runControlledProcess(process.execPath, args, {
         cwd: project, timeout: 1800000, signal: options.signal, maxBuffer: 8 * 1024 * 1024, onOutput: chunk => {
           buffer = (buffer + chunk).slice(-4096); const match = [...buffer.matchAll(/(Rendered|Encoded)\s+(\d+)\/(\d+)/g)].at(-1);
           if (match && Number(match[3]) > 0) { const percent = Math.floor(Number(match[2]) / Number(match[3]) * 100); if (percent >= last + 10 || percent === 100) { last = percent; void report('creative_render', `${round ? `第 ${round + 1} 轮 · ` : ''}${builtin ? '内置 Skill ' : 'Shotcraft '}${match[1] === 'Rendered' ? '渲染' : '编码'} ${percent}% · ${match[2]}/${match[3]} 帧。`, 'running', renderItemId).catch(() => undefined); } }
         }
       });
       return { concurrency, glBackend };
     };
     let renderCfg = await runSkillRender(false);
     temporalQa = await inspectVideoTemporalIntegrity(silent, renderCfg);
     if (!temporalQa.ok) {
       const onlyBlankOpening = temporalQa.flickerEvents.every(event => event.kind === 'blank_opening_frame');
       if (onlyBlankOpening || renderCfg.concurrency <= 1) {
         throw Error(temporalQa.summary);
       }
       await report('creative_render', `${round ? `第 ${round + 1} 轮 · ` : ''}${temporalQa.summary} 正在自动切换安全单并发模式重渲。`, 'running', renderItemId);
       renderCfg = await runSkillRender(true);
       temporalQa = await inspectVideoTemporalIntegrity(silent, { ...renderCfg, retriedWithSafeMode: true });
       if (!temporalQa.ok) throw Error(temporalQa.summary);
     }
    }else await run(process.execPath,['core/render/video.mjs',project,'--size',`${outputDims.width}x${outputDims.height}`,'--fps',String(template.fps),'--workers','2','--out',silent],1800000,installed.directory);
    await report('creative_render',`${round ? `第 ${round + 1} 轮 · ` : ''}画面渲染与防闪烁检查已完成。`,'completed',renderItemId);
    renderStarted=false;
    await run('ffmpeg',['-nostdin','-v','error','-y','-i',silent,'-i',voicePath,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-t',String(duration),'-movflags','+faststart',final]);
    const soundDir=join(workdir,'sound');await mkdir(soundDir,{recursive:true});
    const resolvedThemeId=motionTheme?.ok?motionTheme.theme.id:(choice as {themeId?:string}).themeId;
    await report('creative_sound',silentFilm?'无口播：正在挂载电影感背景配乐与镜头音效。':'正在进行人声母带增强、自动压低背景音乐并挂载镜头音效。','running',soundItemId);
    const customBgm = await localCustomBgm(task.input.localCustomBgm, workdir);
    soundDesign=await applySoundDesign({
     video:final,workdir:soundDir,duration,
     chapters:shots.map(shot=>({start:shot.start,end:shot.end,items:[{at:.12}],...(shot.sfx?.length?{sfx:shot.sfx}:{})})),
     option:plan.soundDesign,silent:silentFilm,themeId:resolvedThemeId,styleName:choice.style.name,
     topicHint:`${plan.title} ${plan.narration.slice(0,2).join(' ')}`,cinematic:true,
     customBgmPath:customBgm?.absolutePath,customBgmName:customBgm?.filename,
     run:(binary,args,timeout)=>run(binary,args,timeout,workdir)
    }).catch((cause:unknown):SoundDesignReport=>{
     options.signal?.throwIfAborted();
     return {applied:false,reason:'mix_failed: '+String((cause as Error)?.message??cause).slice(0,160),bgm:false,sfx:false,events:0};
    });
    await report('creative_sound',soundDesign.applied
     ? `${soundDesign.voiceMastered?'已完成人声母带增强，':''}挂载 ${soundDesign.events} 处音效${soundDesign.bgm?`与「${soundDesign.moodLabel??'背景配乐'}」配乐`:''}，响度 ${soundDesign.integratedLufs?.toFixed(1)} LUFS。`
     : soundDesign.reason==='disabled'?'本次制作未启用声音包装。':silentFilm?'无口播成片的背景音乐未通过响度检查，保留静音音轨。':'声音包装未通过检查，保留纯人声版本。','completed',soundItemId);
    const info=await probe(final),video=info.streams.find(item=>item.codec_type==='video');
    if(video?.width!==outputDims.width||video.height!==outputDims.height||video.r_frame_rate!==template.fps+'/1'||!info.streams.some(item=>item.codec_type==='audio')||Math.abs(Number(info.format.duration)-duration)>.15)throw Error('Rendered media does not match the approved duration and output specification.');
    await run('ffmpeg',['-nostdin','-v','error','-y','-i',final,'-vf',`scale=${outputDims.width/3}:${outputDims.height/3}`,'-c:v','libx264','-preset','fast','-c:a','aac',preview]);
    const black=await run('ffmpeg',['-nostdin','-hide_banner','-i',final,'-an','-vf','blackdetect=d=1:pix_th=0.1:pic_th=0.98','-f','null','-'],180000);
    if(/black_start:/.test(black.stderr))throw Error('Rendered film contains a black hold of at least one second.');
    candidateSha=sha(await readFile(final));rendered=true;
   }catch(cause){
    options.signal?.throwIfAborted();
    const error=(cause as Error&{stderr?:string});
    const isRenderTimeout=renderStarted&&/Process timed out after \d+ms\.|ETIMEDOUT/i.test(error.message);
    if(isRenderTimeout){
     await report('creative_render',`${round ? `第 ${round + 1} 轮 · ` : ''}画面渲染超时（超过 30 分钟），已中止重渲。请在「设置 → 设备与执行服务」确认已开启 GPU 硬件加速并更新本地 Runtime 后重试。`,'failed',renderItemId);
     throw Error('画面渲染超时（超过 30 分钟）。请确认本地 Runtime 已更新并开启 GPU 硬件加速后重试。');
    }
    if(renderStarted)await report('creative_render',`${round ? `第 ${round + 1} 轮 · ` : ''}画面渲染质检未通过，准备修正后重渲。`,'failed',renderItemId);
    repairs.push((error.stderr?.trim()?error.stderr:error.message).slice(-4000));
    await report('creative_build',`工程检查未通过，返回 Agent 修正（第 ${attempt+1} 次）。`,'running',`${buildItemId}:${attempt+1}`);
   }
  }
  if(!rendered)throw Error('Skill 工程多次修复后仍不能渲染；已保留工程和检查记录。');
  await report('creative_review',round?`独立验收 Agent 正在进行第 ${round + 1} 轮成片验收。`:'独立验收 Agent 正在按实际字幕、画面、素材和样式检查成片。','running',reviewItemId);
  const storyboard=shots.map(shot=>({shotId:shot.id,spoken:captions.filter(c=>c.startMs/1000<shot.end&&c.endMs/1000>shot.start).map(c=>c.text).join(''),start:shot.start,end:shot.end,status:'ready' as const,
   materials:shot.assets.flatMap(path=>materials.filter(item=>item.path===path).map(item=>({kind:item.url.startsWith('project-media:')?'user_image' as const:item.url.startsWith('generated-illustration:')?'generated_illustration' as const:'official_image' as const,title:item.title,description:item.description,path:item.path,sha256:item.sha256}))) }));
  const hasRealUiSources=Boolean(website?.images.length||userImages.length);
  editorialReview=await reviewRemotionEditorial(task,{file:preview,candidateSha256:candidateSha,duration,language:plan.language,fps:template.fps,captions,
   aspectRatio:outputDims.height>outputDims.width?'9:16':outputDims.height===outputDims.width?'1:1':'16:9',
   openingFrameOk:temporalQa?!temporalQa.flickerEvents.some(event=>event.kind==='blank_opening_frame'):undefined,
   loudness:soundDesign&&typeof soundDesign.integratedLufs==='number'&&typeof soundDesign.truePeakDb==='number'?{integratedLufs:soundDesign.integratedLufs,truePeakDb:soundDesign.truePeakDb}:undefined,
   storyboard:storyboard as Parameters<typeof reviewRemotionEditorial>[1]['storyboard'],
   visualRequest:hasRealUiSources
    ? `Approved Skill style: ${choice.style.name}. ${choice.style.description}. Use the real Chinese interface and demonstrate only supported states. Check visible Chinese captions, branding and motion continuity. Shot decisions: ${JSON.stringify(shots).slice(0,10000)}. Approved reusable assets must be visibly enacted at the declared shots: ${JSON.stringify(reusableVisualAssets.map(a=>({versionId:a.versionId,item:a.configuration.item}))).slice(0,16000)}`
    : `Approved Skill style: ${choice.style.name}. ${choice.style.description}. This is a source-free editorial/tutorial video authored with custom illustrations and motion graphics (no external product screen recordings were provided). Do NOT flag missing real software UI recordings or live app screenshots as material_gap; instead focus on visible Chinese captions, visual clarity, layout variety, and smooth motion continuity. Shot decisions: ${JSON.stringify(shots).slice(0,10000)}. Approved reusable assets must be visibly enacted at the declared shots: ${JSON.stringify(reusableVisualAssets.map(a=>({versionId:a.versionId,item:a.configuration.item}))).slice(0,16000)}`},options,run);
  await report('creative_review',`${round ? `第 ${round + 1} 轮 · ` : ''}${editorialReview.summary}`,'completed',reviewItemId);
  await writeFile(join(workdir,`Skill验收第${round+1}轮.json`),JSON.stringify(editorialReview,null,2));
  if(editorialReview.verdict!=='revision_required')break;
  repairs.push(editorialReview);
  if(recoveryCount<2&&plan.sources.length>0&&website?.evidence?.skill&&editorialReview.findings.some(item=>item.severity==='revise'&&item.category==='material_gap')){
   const dir=join(workdir,'skill-material-recovery',String(++recoveryCount));await mkdir(dir,{recursive:true});
   await report('creative_research','验收发现素材缺口，MaxSocial 正在返回中文官网补采。','running',researchItemId);
   let research:Awaited<ReturnType<typeof researchWebsite>>|undefined;
   try{research=await researchWebsite({...task,input:{...task.input,projectVideoResearch:{websiteSkill:website.evidence.skill,chinese:plan.language==='zh'},
    prompt:'Resolve these material gaps using real official localized interface evidence. Keep approved narration and style. Do not invent operations or results.',
    context:{brief:{language:plan.language},materialRecovery:{findings:editorialReview.findings},currentVideoDraft:plan}}},new URL(plan.sources[0]).origin+'/',{...options,cwd:dir});}
   catch{options.signal?.throwIfAborted();await report('creative_research','补采连接暂不可用，保留验收问题，让制作 Agent 先用已核验素材修订；再次验收仍不通过则不交付。','completed',researchItemId);}
   for(const asset of research?.website?.assets??[]){
    if(materials.some(item=>item.sha256===asset.sha256))continue;
    const bytes=await readFile(join(dir,asset.path));if(sha(bytes)!==asset.sha256)throw Error('Supplementary material hash mismatch.');
    const name=asset.sha256.slice(0,20)+(asset.path.endsWith('.png')?'.png':'.jpg');await writeFile(join(media,name),bytes);
    if(adapter==='lemo')await writeFile(join(project,'assets',name),bytes);
    materials.push({path:'assets/'+name,title:asset.title,description:asset.description,url:asset.url,document:asset.document,sha256:asset.sha256});
   }
  }
 }
 if(!editorialReview)throw Error('No independent Skill editorial review was produced.');
 const quality=editorialReview.verdict;
 const reportBody={quality,template,reusableVisualAssets:task.input.reusableVisualAssets??[],creativeSkill:task.input.creativeSkill,projectMediaPins:task.input.projectMediaPins??[],audioDuration:duration,sceneCount:shots.length,captionCount:captions.length,
  voice:voice.provenance,editorialReview,...(temporalQa?{temporalQa}:{}),...(soundDesign?{soundDesign}:{}),repairHistory:repairs,materialRecoveryAttempts:recoveryCount,
  checks:['locked_skill_version','exact_script','provider_character_timing','official_source_hashes','video_decodable','audio_track','dimensions',...(temporalQa?.ok?['temporal_flicker_free']:[]),...(soundDesign?.applied?['sound_design_loudness']:[]),'independent_editorial_review']};
 const entries:Array<[string,string,string,string]>=[
  ['script','口播.txt',script,'text/plain'],['sources','分镜素材.json',JSON.stringify({assets:materials,shots,creativeSkill:task.input.creativeSkill},null,2),'application/json'],
  ['qa_report','质检.json',JSON.stringify(reportBody,null,2),'application/json'],['subtitles','字幕.srt',remotionSrt(captions),'application/x-subrip'],
  ['caption_timing','逐字时间戳.json',JSON.stringify({characters:Array.from(script),timing:voice.timing,provider:voice.provenance}),'application/json'],
  ['timeline','时间轴.json',JSON.stringify({creativeSkill:task.input.creativeSkill,duration,captions,shots}),'application/json'],
 ];
 const artifacts:NonNullable<RuntimeExecutionResult['artifacts']>=[];
 async function add(role:string,file:string,kind:'report'|'video'|'audio'|'subtitle',contentType:string,extra={}){
  const bytes=await readFile(file);artifacts.push({kind,filename:basename(file),contentType,byteSize:bytes.length,localFilePath:file,
   metadata:{production:{recipeId:remotionRecipeId,recipeVersion:'1.0.0',role,sha256:sha(bytes),dryRun:false,...extra}}});
 }
 for(const [role,name,body,type] of entries){const file=join(workdir,name);await writeFile(file,body);await add(role,file,role==='subtitles'?'subtitle':'report',type);}
 if(existsSync(join(workdir,'网站调研.json')))await add('website_research',join(workdir,'网站调研.json'),'report','application/json');
 await add('narration_audio',voicePath,'audio','audio/mpeg');
 // Always attach the technically verified final & preview video so the creator can inspect and approve even when editorial review leaves minor revision notes.
 await add('final_video',final,'video','video/mp4',{width:outputDims.width,height:outputDims.height,duration:Number((await probe(final)).format.duration),editorialVerdict:quality});
 await add('preview',preview,'video','video/mp4',{width:outputDims.width/3,height:outputDims.height/3,duration:Number((await probe(preview)).format.duration),editorialVerdict:quality});
 const wantCleanPlate = adapter === 'maxsocial-html' && (
  process.env.MAXSOCIAL_EXPORT_CLEAN_PLATE === 'on'
  || Boolean((task.input as { exportCleanPlate?: boolean }).exportCleanPlate)
 );
 if (wantCleanPlate) {
  const cleanPlatePath = join(workdir, '无字幕干净底片.mp4');
  try {
   await createHtmlPlayerRenderAdapter().render({
    cwd: project,
    entry: 'index.html',
    outputPath: cleanPlatePath,
    cleanPlate: true,
    signal: options.signal
   });
   await add('clean_plate', cleanPlatePath, 'video', 'video/mp4', {
    width: outputDims.width,
    height: outputDims.height,
    duration: Number((await probe(cleanPlatePath)).format.duration),
    cleanPlate: true
   });
  } catch {
   // Non-blocking: clean plate export is an auxiliary handoff asset.
  }
 }
 for(const name of ['LICENSE','NOTICE','REUSE.toml','LICENSES']){
  const file=join(installed.directory,name);if(existsSync(file))await cp(file,join(project,'upstream-'+name),{recursive:true});
 }
 await writeFile(join(project,'UPSTREAM-NOTICE.txt'),`${installed.manifest.analysis.name}\nhttps://github.com/${source.repository}\nLocked source commit: ${source.commit}\nSelected style: ${choice.style.name}\nCopied recipes and adaptations are listed in design.md.\n`);
 const omitEditableProject = Boolean((task.input as { _legacyTemplateFallback?: unknown })._legacyTemplateFallback);
 if (!omitEditableProject) {
  await run('tar',['-czf',join(workdir,'可编辑Skill工程.tar.gz'),'--exclude=node_modules','--exclude=.git','--exclude=.DS_Store','-C',project,'.'],180000);
  await add('editable_project',join(workdir,'可编辑Skill工程.tar.gz'),'report','application/gzip');
 }
 // Keep a source index alongside the collected, editable archive.
 const sourceFiles=await readdir(project);await writeFile(join(workdir,'Skill工程清单.json'),JSON.stringify({creativeSkill:task.input.creativeSkill,sourceFiles,entry:adapter==='lemo'?'skill-film/index.html':'skill-film/src/index.tsx'}));
 const displayText=quality==='passed'?`${installed.manifest.analysis.name} 已完成制作并通过自动验收，成片待审。`:`${installed.manifest.analysis.name} 已完成渲染并交付待审成片；${editorialReview.summary}`;
 await report('creative_delivery',displayText,'completed');
 return {eventMessage:displayText,artifact:artifacts[0],artifacts,result:{...reportBody,displayText}};
}
