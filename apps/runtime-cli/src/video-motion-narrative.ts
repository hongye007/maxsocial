import {motionRelayTarget,type MotionGraphic,type MotionGraphicChoice,type MotionChainChoice,type MotionRelayBoard} from '@maxsocial/shared';
import {narrationAnchor,type Caption} from './video-timeline.js';
import type {EditorialShots} from './video-editorial-repair.js';

function fact(captions:Caption[],e:{caption:number;literal:string},start:number,end:number){
 const cue=captions[e.caption],at=cue&&narrationAnchor(cue,e.literal);
 if(at===undefined||at<start-.035||at>=end)throw Error('数据或节点必须引用本段口播中的原文及实际时间戳。');
 return Math.max(0,at-start);
}
function numericLiteral(text:string,value:number){
 const numbers=text.match(/-?\d+(?:\.\d+)?/gu)?.map(Number)??[];
 const chinese:Record<string,number>={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
 const literals=text.match(/[零一二两三四五六七八九十百千万]+/gu)??[];
 return numbers.includes(value)||literals.some(literal=>literal.length===1?chinese[literal]===value:
  /^[一二两三四五六七八九]?十[一二三四五六七八九]?$/u.test(literal)&&
   (literal.startsWith('十')?10:chinese[literal[0]!]!*10)+(literal.endsWith('十')?0:chinese[literal.at(-1)!]!)===value);
}
export function compileGraphic(choice:MotionGraphicChoice,captions:Caption[],start:number,end:number):MotionGraphic{
 if(choice.kind==='number'){
  const at=fact(captions,choice.evidence,start,end);
  if(!numericLiteral(choice.evidence.literal,choice.value)||choice.unit&&!choice.evidence.literal.includes(choice.unit))throw Error('数字与单位缺少逐字口播依据，不能编造指标。');
  return {...choice,at};
 }
 if(choice.kind==='category')return {...choice,items:choice.items.map(item=>{
  if(!item.evidence.literal.includes(item.label))throw Error('分类名称必须来自已确认口播。');
  return {...item,at:fact(captions,item.evidence,start,end)};
 })};
 const points=choice.points.map(p=>{
  if(!numericLiteral(p.evidence.literal,p.value)||!p.evidence.literal.includes(p.label)||choice.unit&&!p.evidence.literal.includes(choice.unit))throw Error('折线数据点的数值、标签和单位需要真实口播依据。');
  return {...p,at:fact(captions,p.evidence,start,end)};
 });
 if(points.some((p,i)=>i>0&&p.at<=points[i-1]!.at))throw Error('折线图数据点必须随实际讲解依次出现。');
 return {...choice,points};
}
export function compileRelay(choice:MotionChainChoice,current:EditorialShots,captions:Caption[]):{board:MotionRelayBoard;first:number;last:number}{
 const first=current.chapters.findIndex(c=>c.id===choice.first),last=current.chapters.findIndex(c=>c.id===choice.last);
 if(first<0||last<first)throw Error('对象接力必须引用相邻的当前镜头范围。');
 const start=current.chapters[first]!.start,end=current.chapters[last]!.end;
 fact(captions,choice.object.evidence,start,end);
 if(!choice.object.evidence.literal.includes(choice.object.label))throw Error('接力对象身份必须来自本段口播。');
 const nodes=choice.nodes.map((node,i)=>{
  fact(captions,node.evidence,start,end);
  if(!node.evidence.literal.includes(node.label))throw Error('接力站点必须来自本段口播。');
  return {label:node.label,target:motionRelayTarget(i,choice.nodes.length)};
 });
 const events=choice.cues.map(cue=>{
  const caption=captions[cue.caption],at=caption&&narrationAnchor(caption,cue.phrase);
  if(at===undefined||at<start||at+.85>end||!nodes[cue.from]||!nodes[cue.to]||cue.from===cue.to)throw Error('对象交接需要真实口播锚点、两个不同的站点与足够的到达时间。');
  return {asset:choice.camera?'camera-handoff' as const:'object-relay' as const,version:'1.0.0' as const,at:at-start,until:end-start,
   label:cue.label,target:nodes[cue.from]!.target,nextTarget:nodes[cue.to]!.target,space:'world' as const};
 });
 if(events.some((e,i)=>i>0&&(e.at<=events[i-1]!.at+.85||e.target.left!==events[i-1]!.nextTarget.left)))throw Error('对象交接必须有足够运动时间，并从同一个对象的上一落点继续。');
 events.forEach((e,i)=>{e.until=events[i+1]?.at??end-start;});
 return {first,last,board:{id:choice.id,start,end,object:{id:choice.object.id,label:choice.object.label},nodes,events,camera:choice.camera}};
}

/** Create planning units at actual caption boundaries, preserving continuous media playback. */
export function motionPlanningUnits(current:EditorialShots,captions:Caption[]):EditorialShots{
 const chapters=current.chapters.flatMap(chapter=>{
  const bounds=[chapter.start];
  if(chapter.end-chapter.start>8)for(const cue of captions){const at=cue.startMs/1000;
   if(at>=bounds.at(-1)!+4&&at<chapter.end-2.4)bounds.push(at);
  }
  bounds.push(chapter.end);
  return bounds.slice(0,-1).map((start,i)=>{
   const offset=start-chapter.start,end=bounds[i+1]!;
   return {...chapter,id:bounds.length>2?chapter.id+'-cut-'+i:chapter.id,start,end,
    continuityId:bounds.length>2?chapter.id:undefined,motions:undefined,motionGraphic:undefined,motionRelay:undefined,
    highlights:chapter.highlights?.map(cue=>({...cue,at:cue.at-offset})),
    items:chapter.items.map(item=>({...item,...(item.kind==='video'?{mediaStart:(item.mediaStart??0)+offset,mediaEnd:(item.mediaStart??0)+offset+end-start}:{}),at:Math.max(0,(item.at??0)-offset)}))};
  });
 });
 return {...current,chapters,storyboard:chapters.map(chapter=>{
  const original=current.storyboard.find(s=>chapter.start>=s.start&&chapter.end<=s.end)!;
  return {...original,shotId:chapter.id,start:chapter.start,end:chapter.end,motionAssets:undefined,
   spoken:captions.filter(c=>c.startMs/1000<chapter.end&&c.endMs/1000>chapter.start).map(c=>c.text).join(''),
   materials:original.materials.map(material=>({...material,...(material.kind==='official_demo'?{sourceStart:(material.sourceStart??0)+chapter.start-original.start,sourceEnd:(material.sourceStart??0)+chapter.end-original.start}:{})}))};
 })};
}
