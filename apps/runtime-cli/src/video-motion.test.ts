import assert from 'node:assert/strict';
import {motionAssets,motionSelectionSchema,readRemotionTemplate} from '@maxsocial/shared';
import {compileMotionBeats,supportsMotionAssets} from './video-motion.js';
import {applyMotionChoices} from './video-motion-planner.js';
import {compileGraphic,compileRelay,motionPlanningUnits} from './video-motion-narrative.js';

const target={left:.1,top:.2,width:.3,height:.2};
const context={continuous:true,comparison:false,stateChanges:true};
const cue={at:1.84,label:'确认并继续',target,motion:{id:'guide-to-target',version:'1.0.0'} as const};
const beats=compileMotionBeats([cue,{...cue,at:3.2,motion:{id:'state-change',version:'1.0.0'}}],5.2,context);
assert.deepEqual(beats.map(beat=>[beat.at,beat.until]),[[1.84,3.2],[3.2,5.2]],'Keep actual anchors; never force the first cue to scene zero.');
assert.deepEqual(compileMotionBeats([{at:0,label:'No useful emphasis'}],4,context),[],'No automatic quota.');
assert.equal(motionAssets.length,46);
assert.equal(new Set(motionAssets.map(asset=>asset.id)).size,46);
assert.equal(motionSelectionSchema.safeParse({id:'guide-to-target',version:'2.0.0'}).success,false);
assert.throws(()=>compileMotionBeats([{...cue,target:undefined}],5.2,context),/目标位置/u);
assert.throws(()=>compileMotionBeats([{...cue,motion:{id:'state-change',version:'1.0.0'}}],5.2,{...context,stateChanges:false}),/前后状态/u);
assert.throws(()=>compileMotionBeats([{...cue,motion:{id:'before-after',version:'1.0.0'}}],5.2,context),/两份/u);
assert.throws(()=>compileMotionBeats([{...cue,motion:{id:'step-relay',version:'1.0.0'}}],5.2,context),/第二个目标/u);
assert.throws(()=>compileMotionBeats([{...cue,target:{...target,left:.9}}],5.2,context),/inside/u);
for(const asset of motionAssets){
 const graphic=asset.id==='number-lock'?'number':asset.id==='line-chart'?'line':asset.id==='category-map'?'category':undefined;
 const value=compileMotionBeats([{...cue,motion:{id:asset.id,version:'1.0.0',nextTarget:{...target,top:.6}}}],5.2,{...context,comparison:true,graphic,relay:true});
 assert.equal(value[0]?.asset,asset.id);
}
assert.ok(readRemotionTemplate('trending-blue-grid-remotion','1.0.5')?.motionPack);
assert.ok(readRemotionTemplate('comic-product-comparison','0.4.0')?.motionPack);
assert.equal(readRemotionTemplate('trending-blue-grid-remotion','1.0.4')?.archiveSha256,'0d48ee958c25eb501b90bf3099edb846dff5ea1e3e36688c9e75e0a95466539e');
assert.equal(readRemotionTemplate('comic-product-comparison','0.3.0')?.version,'0.3.0');
const chapter={id:'approval',start:39.44,end:44.64,title:'审批',layout:'single',source:'official',summary:'',evidence:['https://example.test/demo'],
 items:[{kind:'video',label:'审批',path:'assets/demo.mp4',mediaStart:22,mediaEnd:27.2}]};
const original={chapters:[chapter],storyboard:[{shotId:chapter.id,start:chapter.start,end:chapter.end,spoken:'审批通过',status:'official_demo',materials:[]}],materials:[],warnings:0};
const caption={text:'审批通过',startMs:41280,endMs:42640,timestampMs:null,confidence:null,section:0,words:[{text:'审',startMs:41280}]};
const picked=applyMotionChoices(original,{shots:[{shotId:'approval',reason:'真实控件',cues:[{caption:0,label:'确认按钮',target,motion:cue.motion}]}]},[caption]);
const retained=applyMotionChoices(original,{shots:[{shotId:'approval',reason:'当前录屏已经解释清楚，不追加动效',cues:[]}]},[caption]);
assert.deepEqual(retained.chapters[0]!.items,chapter.items);
assert.deepEqual(retained.chapters[0]!.motions,[],'Keeping useful footage is a valid explicit choice, not a contract failure.');
assert.ok(Math.abs(picked.chapters[0]!.motions![0]!.at-1.84)<1e-6);
assert.equal(compileMotionBeats([{...cue,motion:{...cue.motion,holdSeconds:.8}}],5.2,context)[0]!.until,2.64);
assert.deepEqual(picked.chapters[0]!.items,chapter.items,'Motion choice must not change source cuts.');
assert.deepEqual(original.chapters,[chapter],'Selection must not mutate the archived plan.');
assert.throws(()=>applyMotionChoices(original,{shots:[{shotId:'approval',reason:'out of scene',cues:[{caption:0,label:'目标',target,motion:cue.motion}]}]},[{...caption,startMs:45000}]),/真实口播/u);
const diagram=applyMotionChoices(original,{shots:[{shotId:'approval',reason:'缺少真实后态，明确标注流程示意',mode:'diagram',nodes:['负责人决定','放行','返工'],
 cues:[{caption:0,label:'放行分支',motion:{id:'branch-return',version:'1.0.0',targetNode:0,nextNode:1}}]}]},[caption]);
assert.equal(diagram.chapters[0]!.story,'diagram');
assert.equal(diagram.chapters[0]!.motionDiagram?.length,3);
assert.equal(diagram.storyboard[0]!.status,'template_graphic');
assert.equal(diagram.storyboard[0]!.motion?.effect,'process');
assert.deepEqual(diagram.chapters[0]!.items,[],'A labelled diagram cannot masquerade as recorded product evidence.');
assert.throws(()=>applyMotionChoices(original,{shots:[{shotId:'approval',reason:'invalid fabricated result',mode:'diagram',nodes:['前','后'],
 cues:[{caption:0,label:'假通过',motion:{id:'state-change',version:'1.0.0',targetNode:0}}]}]},[caption]),/前后状态/u);
assert.throws(()=>compileMotionBeats([cue,{...cue,at:3,motion:{id:'paired-compare',version:'1.0.0',nextTarget:target}}],5.2,{...context,comparison:true}),/同一种/u);
assert.equal(supportsMotionAssets({template:readRemotionTemplate('trending-blue-grid-remotion')!}),true);
assert.equal(supportsMotionAssets({template:readRemotionTemplate('product-capture-promo')!}),true);
assert.equal(supportsMotionAssets({template:readRemotionTemplate('product-capture-promo','0.1.0')!}),false);
assert.equal(supportsMotionAssets({template:readRemotionTemplate('trending-blue-grid-remotion','1.0.5')!}),false,'Historical renderers must not receive newer motion contracts.');
const facts=[{...caption,text:'两种工作方式',startMs:40000,endMs:42000,words:undefined},{...caption,text:'Codex 和 Claude Code',startMs:43000,endMs:45000,words:undefined}];
assert.equal(compileGraphic({kind:'number',label:'工作方式',value:2,unit:'种',evidence:{caption:0,literal:'两种工作方式'}},facts,39,46).at,1);
assert.throws(()=>compileGraphic({kind:'number',label:'工作方式',value:200,unit:'种',evidence:{caption:0,literal:'两种工作方式'}},facts,39,46),/不能编造/u);
assert.throws(()=>compileGraphic({kind:'number',label:'工作方式',value:1,unit:'种',evidence:{caption:0,literal:'一百种'}},[{...facts[0]!,text:'一百种'}],39,46),/不能编造/u);
assert.throws(()=>compileGraphic({kind:'category',label:'工具',items:[{label:'不存在',evidence:{caption:1,literal:'Codex'}}]},facts,39,46),/名称/u);
assert.throws(()=>compileMotionBeats([{...cue,motion:{id:'number-lock',version:'1.0.0'}}],5.2,context),/数据编排/u);
assert.throws(()=>compileMotionBeats([{...cue,motion:{id:'camera-handoff',version:'1.0.0',nextTarget:target}}],5.2,context),/连续对象/u);
const continuous={...original,chapters:[{...chapter,start:39,end:50}],storyboard:[{...original.storyboard[0]!,start:39,end:50}]};
const split=motionPlanningUnits(continuous,facts);
assert.equal(split.chapters[0]!.start,39);assert.equal(split.chapters.at(-1)!.end,50);
assert.equal(split.chapters[1]!.items[0]!.mediaStart,split.chapters[1]!.start-39+22,'Split must continue source playback, never restart footage.');
const relayFacts=[{...facts[0]!,text:'需求进入人工审批',startMs:40000},{...facts[0]!,text:'审批通过后继续执行',startMs:44000}];
const chain={id:'request-route',first:'approval',last:'approval',reason:'审批后进入下游',object:{id:'request',label:'需求',evidence:{caption:0,literal:'需求'}},
 nodes:[{label:'人工审批',evidence:{caption:0,literal:'人工审批'}},{label:'继续执行',evidence:{caption:1,literal:'继续执行'}}],camera:true,
 cues:[{caption:1,from:0,to:1,label:'通过后继续'}]};
const board=compileRelay(chain,continuous,relayFacts).board;
assert.equal(board.events[0]!.at,5);assert.equal(board.events[0]!.asset,'camera-handoff');
assert.throws(()=>compileRelay({...chain,object:{...chain.object,label:'伪造对象'}},continuous,relayFacts),/身份/u);
console.log('Motion assets: literal facts, continuous identity, audio anchors, evidence requirements and 46 selections passed.');
