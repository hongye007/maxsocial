import type { BriefImpact } from './creator-api';

const briefFieldLabels: Record<string,string> = {
  topic:'主题', objective:'目标', audience:'受众', coreArgument:'核心观点', angle:'内容角度',
  outline:'内容结构', platforms:'目标平台', format:'表现形式', language:'语言',
  constraints:'制作约束', openQuestions:'待确认事项', successSignal:'成功标准', resourceNeeds:'生产资源'
};

function briefValue(value: unknown): string {
  if (Array.isArray(value)) return value.length ? value.join('、') : '未填写';
  return typeof value === 'string' && value ? value : value == null ? '未填写' : String(value);
}

export function ProductionBriefImpact({impact,github=false}:{impact:BriefImpact;github?:boolean}) {
  return <section aria-label="Brief 变更影响">
    <h3>Brief 变更影响</h3>
    <p>{impact.changedFields.length ? '已修改：'+impact.changedFields.map(field=>briefFieldLabels[field]??field).join('、')+'。' : '当前 Brief 是新的版本。'}</p>
    {impact.changes.length?<details>
      <summary>查看修改前后</summary>
      <dl>{impact.changes.map(change=><div key={change.field}>
        <dt>{briefFieldLabels[change.field]??change.field}</dt>
        <dd>原值：{briefValue(change.before)}</dd>
        <dd>新值：{briefValue(change.after)}</dd>
      </div>)}</dl>
    </details>:null}
    {impact.sourcesChanged?<p>来源已变化，请核对引用。</p>:null}
    {impact.recipeChanged?<p>配方选择已变化，请重新核对准备要求。</p>:null}
    {impact.reviewNarration?<p>{github?'请核对开场、条目口播和收尾。':'请核对配文或脚本。'}</p>:null}
    {impact.reviewMaterials?<p>请核对展示图片和对应的文件版本。</p>:null}
    <p>{github?'重新确认素材后准备工程，再检查生产计划并授权。':'确认新 Brief 后，重新检查生产计划并授权。'}旧成品和审批保留在历史版本中。</p>
  </section>;
}
