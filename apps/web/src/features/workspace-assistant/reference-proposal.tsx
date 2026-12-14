'use client';
import type { ExtractionProposal } from '@maxsocial/shared';
import { ReferenceMedia } from '../creator-ui/reference-extraction';

export type AssistantExtraction={id:string;status:string;proposalDigest:string|null;proposal:ExtractionProposal|null;
  source?:{fileId:string;versionId:string;referenceId:string;filename:string};
  result?:{files?:Record<string,{fileId:string;versionId:string;referenceId:string}>;qa?:{summary:string}};
};
const kindNames={style:'风格',template:'模板',motion:'动效'};
export function ReferenceProposalCard({workspaceId,proposal,extraction,active,selected,onSelect}:{
  workspaceId:string;proposal:ExtractionProposal;extraction?:AssistantExtraction;active:boolean;selected:string[];onSelect:(ids:string[])=>void;
}){
  return <section className="cw-assistant-reference" aria-label="参考视频提取方案">
    <header><strong>参考视频提取方案</strong><small>{active?'待确认':extraction?.status==='ready'?'已验收入库':extraction?.status==='producing'?'样片制作与验收中':'历史方案'}</small></header>
    <div className="cw-assistant-reference-items">{proposal.items.map(item=><article key={item.id}>
      <header><span>{kindNames[item.kind]}</span><strong>{item.name}</strong>{active&&<input type="checkbox" aria-label={'提取'+item.name} checked={selected.includes(item.id)} onChange={event=>onSelect(event.target.checked?[...selected,item.id]:selected.filter(id=>id!==item.id))}/>}</header>
      <p>{item.purpose}</p><small>原片 {item.source.start.toFixed(1)}–{item.source.end.toFixed(1)} 秒 · 样片 {item.sampleSeconds}s</small>
      <details><summary>原片依据与复用规则</summary><p>{item.source.evidence}</p><p>{item.mechanism}</p><p>{item.appearance}</p>
        <p>{item.timing.trigger} · 进入 {item.timing.enter}s / 停留 {item.timing.hold}s / 退出 {item.timing.exit}s</p>
        <p>{item.inputs.map(input=>input.description).join('；')}</p><p>{item.limitations.join('；')}</p></details>
      {extraction?.result?.files?.['sample:'+item.id]&&<ReferenceMedia workspaceId={workspaceId} pin={extraction.result.files['sample:'+item.id]!} label={item.name+'样片'}/>}
      {extraction?.result?.files?.['comparison:'+item.id]&&<details><summary>原片 / 样片对照</summary><ReferenceMedia workspaceId={workspaceId} pin={extraction.result.files['comparison:'+item.id]!} label={item.name+'对照'}/></details>}
    </article>)}</div>
    <details><summary>分析范围与不确定点</summary><p>{proposal.coverage.limitations.join('；')}</p><p>{proposal.uncertainties.join('；')}</p></details>
    {extraction?.source?.referenceId&&<details><summary>原片 · {extraction.source.filename}</summary><ReferenceMedia workspaceId={workspaceId} pin={extraction.source} label="参考原片"/></details>}
  </section>;
}
