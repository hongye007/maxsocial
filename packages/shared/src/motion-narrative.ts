import {z} from 'zod';
import type {MotionBeat,MotionDiagramNode} from './motion-assets.js';

const evidence=z.object({caption:z.number().int().nonnegative(),literal:z.string().trim().min(1).max(96)}).strict();
const point=z.object({label:z.string().trim().min(1).max(28),value:z.number().finite(),evidence}).strict();
export const motionGraphicChoiceSchema=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('number'),label:z.string().trim().min(1).max(24),value:z.number().finite(),unit:z.string().max(12),evidence}).strict(),
 z.object({kind:z.literal('line'),label:z.string().trim().min(1).max(24),unit:z.string().max(12),points:z.array(point).min(2).max(8)}).strict(),
 z.object({kind:z.literal('category'),label:z.string().trim().min(1).max(24),items:z.array(z.object({label:z.string().trim().min(1).max(24),evidence}).strict()).min(2).max(8)}).strict()
]);
export type MotionGraphicChoice=z.infer<typeof motionGraphicChoiceSchema>;
export type MotionFact={caption:number;literal:string};
export type MotionGraphic={kind:'number'|'line'|'category';label:string;unit?:string;value?:number;at?:number;
 points?:Array<{label:string;value:number;at:number;evidence:MotionFact}>;
 items?:Array<{label:string;at:number;evidence:MotionFact}>;evidence?:MotionFact};

export const motionChainChoiceSchema=z.object({
 id:z.string().regex(/^[a-z0-9_-]{1,64}$/u),first:z.string().min(1).max(100),last:z.string().min(1).max(100),
 reason:z.string().trim().min(1).max(240),
 object:z.object({id:z.string().regex(/^[a-z0-9_-]{1,64}$/u),label:z.string().trim().min(1).max(12),evidence}).strict(),
 nodes:z.array(z.object({label:z.string().trim().min(1).max(10),evidence}).strict()).min(2).max(4),
 camera:z.boolean(),
 cues:z.array(z.object({caption:z.number().int().nonnegative(),phrase:z.string().trim().min(1).max(23).optional(),
  from:z.number().int().min(0).max(5),to:z.number().int().min(0).max(5),label:z.string().trim().min(1).max(36)}).strict()).min(1).max(10)
}).strict();
export type MotionChainChoice=z.infer<typeof motionChainChoiceSchema>;
export type MotionRelayBoard={id:string;start:number;end:number;object:{id:string;label:string};
 nodes:MotionDiagramNode[];events:MotionBeat[];camera:boolean};
export function motionRelayTarget(index:number,count:number){
 const width=Math.min(.26,.78/count),left=.06+index*.88/count;
 return {left,top:index%2?.57:.18,width,height:.24};
}
