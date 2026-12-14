export type ActualEnvironment='development'|'prototype'|'staging'|'production';
export type PreviewMode='demo'|'product';
export function resolveEnvironment(value:string|undefined,nodeEnv:string|undefined):ActualEnvironment{
 if(value===undefined||value==='')return nodeEnv==='production'?'production':'development';
 if(['development','prototype','staging','production'].includes(value))return value as ActualEnvironment;
 throw new Error('Invalid MAXSOCIAL_DISPLAY_ENV configuration.');
}
export function canPreview(environment:ActualEnvironment){return environment==='development'||environment==='prototype';}
export const environmentLabels:Record<ActualEnvironment,string>={development:'开发环境',prototype:'原型环境',staging:'预发布环境',production:'生产环境'};
export const statusDictionary={
 content:{draft:['草稿','neutral'],editing:['编辑中','info'],ready_for_review:['待审核','warning'],reviewing:['审核中','info'],approved:['已通过','success'],rejected:['已退回','warning'],archived:['已归档','neutral']},
 save:{dirty:['未保存','warning'],saving:['保存中','info'],saved:['已保存','success'],failed:['保存失败','danger']},
 task:{pending:['等待执行','neutral'],queued:['排队中','neutral'],claimed:['执行中','info'],running:['执行中','info'],waiting_approval:['等待确认','warning'],completed:['已完成','success'],failed:['执行失败','danger'],cancel_requested:['取消中','warning'],cancelled:['已取消','neutral'],interrupted:['已中断','warning']},
 production:{pending:['待制作','neutral'],running:['制作中','info'],completed:['制作完成','success'],review_ready:['待审核','warning'],approved:['审核通过','success'],rejected:['审核未通过','danger']},
 publish:{pending:['待准备','neutral'],preparing:['发布包准备中','info'],ready:['发布包已准备','success'],waiting_approval:['等待用户确认','warning'],waiting:['等待平台交接','neutral'],scheduled:['已排期','neutral'],handed_off:['已交接平台','info'],publishing:['平台发布中','info'],published:['已发布','success'],published_demo:['已发布','success'],failed:['发布失败','danger'],cancelled:['已取消','neutral']},
} as const;
export type StatusDomain=keyof typeof statusDictionary;
export function getStatus(domain:StatusDomain,state:string){const record=statusDictionary[domain] as Record<string,readonly[string,string]>;return record[state]??[state,'neutral'];}
