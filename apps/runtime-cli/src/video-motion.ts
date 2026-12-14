import { motionAssets, motionBeatSchema, readRemotionTemplate, semanticMotionRelease, type MotionBeat, type MotionSelection,
  type RemotionInput, type RemotionShotFocus } from '@maxsocial/shared';

export function supportsMotionAssets(plan: Pick<RemotionInput,'template'>) {
  return readRemotionTemplate(plan.template.id,plan.template.version)?.motionPack?.archiveSha256===semanticMotionRelease.archiveSha256;
}

/** Compile only explicit AI choices; no keyword rules or injected motion quota. */
export function compileMotionBeats(cues:Array<{at:number;label:string;target?:RemotionShotFocus;motion?:MotionSelection}>,
  end:number,evidence:{continuous:boolean;comparison:boolean;stateChanges:boolean;graphic?:'number'|'line'|'category';relay?:boolean}) {
  const beats:MotionBeat[]=[];
  if(cues.some(cue=>cue.motion?.id==='paired-compare')&&cues.some(cue=>cue.motion&&cue.motion.id!=='paired-compare'))throw Error('双栏对照镜头需要保持同一种画面结构。');
  for(const [index,cue] of cues.entries()) {
    if(!cue.motion)continue;
    const asset=motionAssets.find(item=>item.id===cue.motion!.id&&item.version===cue.motion!.version);
    if(!asset||!cue.target)throw Error('动效选择需要已登记的版本和真实目标位置。');
    if(asset.requires.includes('relay')&&!evidence.relay)throw Error('对象与镜头交接缺少连续对象编排。');
    if(asset.requires.some(requirement=>requirement.startsWith('graphic:')&&requirement!=='graphic:'+evidence.graphic))throw Error('数字图表需要带来源的数据编排。');
    if(asset.requires.includes('comparison')&&!evidence.comparison)throw Error('对照动效缺少两份可比证据。');
    if(asset.requires.includes('observed_state_change')&&(!evidence.continuous||!evidence.stateChanges))throw Error('原位变更缺少连续录屏中的前后状态。');
    if(asset.requires.includes('visible_result')&&!evidence.continuous)throw Error('结果出现需要包含真实结果的连续录屏。');
    if(asset.requires.includes('nextTarget')&&!cue.motion.nextTarget)throw Error('路径或差异动效缺少第二个目标。');
    const until=Math.min(cues[index+1]?.at??end,end,cue.at+(cue.motion.holdSeconds??end));
    beats.push(motionBeatSchema.parse({asset:asset.id,version:asset.version,at:cue.at,until,label:cue.label,
      target:cue.target,...(cue.motion.nextTarget?{nextTarget:cue.motion.nextTarget}:{})}));
  }
  return beats;
}
