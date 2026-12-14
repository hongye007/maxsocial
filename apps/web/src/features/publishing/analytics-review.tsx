'use client';

import Link from 'next/link';
import { BarChart3, Check, ChevronRight, Info, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PublishJobRecord, PublishMetricSnapshotRecord, PublishPackageRecord } from '../../lib/api/client';
import { Badge, Button, EmptyState } from '../../ui/primitives';
import { CollectionToolbar } from '../../ui/patterns/collection-toolbar';
import { buildAnalyticsRows, type ReviewPeriod } from './analytics-model';
import { checkpointLabel, minimumBaselineSample, type ObservationView } from './review-checkpoints';
import { baselineText } from './review-labels';
import type { MetricEntryTarget } from './metric-entry-drawer';

type ReviewData = { packages: PublishPackageRecord[]; jobs: PublishJobRecord[]; metrics: PublishMetricSnapshotRecord[] };

export function AnalyticsReview({data,zh,canRecord=false,onRecord,onStartReview}:{data:ReviewData;zh:boolean;canRecord?:boolean;onRecord?:(target:MetricEntryTarget)=>void;onStartReview?:(projectIds:string[])=>void}) {
  const text=(cn:string,en:string)=>zh?cn:en;
  const [scope,setScope]=useState<'work'|'project'>('work');
  const [period,setPeriod]=useState<ReviewPeriod>('30');
  const [platform,setPlatform]=useState('all');
  const [view,setView]=useState<ObservationView>('latest');
  const [query,setQuery]=useState('');
  const [sort,setSort]=useState('recent');
  const [selected,setSelected]=useState<string[]>([]);
  const [compareOnly,setCompareOnly]=useState(false);
  const [detail,setDetail]=useState<string>();
  useEffect(()=>{const id=new URLSearchParams(window.location.search).get('work');if(id){setSelected([id]);setDetail(id);setPeriod('all');}},[]);
  const rows=buildAnalyticsRows({...data,scope,period,platform,query,view}).sort((a,b)=>
    sort==='impressions'?b.impressions-a.impressions:sort==='rate'?(b.rate??-1)-(a.rate??-1):b.latestAt.localeCompare(a.latestAt));
  const comparing=rows.filter(row=>selected.includes(row.id));
  const shown=compareOnly&&comparing.length?comparing:rows;
  const current=rows.find(row=>row.id===detail);
  const jobCount=rows.reduce((sum,row)=>sum+row.jobs.length,0);
  const trackedCount=rows.reduce((sum,row)=>sum+row.metrics.length,0);
  const impressions=rows.reduce((sum,row)=>sum+row.impressions,0);
  const engagements=rows.reduce((sum,row)=>sum+row.engagements,0);
  const maxImpressions=Math.max(1,...shown.map(row=>row.impressions));
  const platforms=[...new Set(data.jobs.filter(job=>job.status==='published').map(job=>job.platform||job.channel?.platform).filter((item):item is string=>!!item))];
  const format=(value:number)=>value.toLocaleString(zh?'zh-CN':'en-US');
  const date=(value:string)=>new Date(value).toLocaleString(zh?'zh-CN':'en-US');
  const hasFilters=view!=='latest'||period!=='30'||platform!=='all'||query.trim()!==''||sort!=='recent'||scope!=='work';
  function resetComparison(){setSelected([]);setCompareOnly(false);setDetail(undefined);}
  function reset(){resetComparison();setView('latest');setPeriod('30');setPlatform('all');setQuery('');setSort('recent');setScope('work');setSelected([]);setDetail(undefined);}

  return <div className="cw-analytics">
    <CollectionToolbar label={text('复盘筛选','Analytics filters')} query={query} onQuery={value=>{setQuery(value);resetComparison();}} placeholder={text('搜索作品、项目或账号','Search releases, projects or accounts')}
      segments={{label:text('汇总范围','Group by'),value:scope,onChange:value=>{setScope(value as typeof scope);resetComparison();},options:[{value:'work',label:text('按作品','By release')},{value:'project',label:text('按项目','By project')}]}}
      selects={[
        {key:'view',label:text('观察点','Checkpoint'),value:view,onChange:value=>{setView(value as ObservationView);resetComparison();},searchable:false,options:(['latest','d1','d3','d7'] as const).map(value=>({value,label:value==='latest'?text('最新累计','Latest'):text(`${checkpointLabel(value,zh)} 同龄对比`,`${checkpointLabel(value,zh)} same age`)}))},
        {key:'period',label:text('发布于','Published'),value:period,onChange:value=>{setPeriod(value as ReviewPeriod);resetComparison();},searchable:false,options:[{value:'7',label:text('近 7 天','Last 7 days')},{value:'30',label:text('近 30 天','Last 30 days')},{value:'90',label:text('近 90 天','Last 90 days')},{value:'all',label:text('全部时间','All time')}]},
        {key:'platform',label:text('平台','Platform'),value:platform,onChange:value=>{setPlatform(value);resetComparison();},searchable:false,options:[{value:'all',label:text('全部平台','All platforms')},...platforms.map(value=>({value,label:value}))]},
        {key:'sort',label:text('排序','Sort'),value:sort,onChange:setSort,searchable:false,options:[{value:'recent',label:text('最近发布','Recently published')},{value:'impressions',label:text('曝光最高','Most impressions')},{value:'rate',label:text('互动率最高','Highest engagement rate')}]}
      ]} hasFilters={hasFilters} onReset={reset} count={rows.length} countLabel={text(`${rows.length} 个${scope==='work'?'作品':'项目'}`,`${rows.length} ${scope==='work'?'releases':'projects'}`)} />
    <dl className="cw-operation-summary" aria-label={text('复盘概览','Analytics overview')}>
      <div><dt>{text('发布记录','Published records')}</dt><dd>{format(jobCount)}</dd></div>
      <div><dt>{text('指标覆盖','Metric coverage')}</dt><dd>{trackedCount} <span>/ {jobCount}</span></dd></div>
      <div><dt>{text('累计曝光','Cumulative impressions')}</dt><dd>{trackedCount?format(impressions):'—'}</dd></div>
      <div><dt>{text('累计互动','Cumulative engagements')}</dt><dd>{trackedCount?format(engagements):'—'}</dd></div>
    </dl>
    <div className="cw-analytics-context"><Info aria-hidden="true" /><p>{text('按发布时间筛选，每条发布记录只取最新累计指标；未记录的数据以「—」表示。不同平台的统计口径与观察时长可能不同。','Filtered by publication date. Each post uses its latest cumulative metrics; missing data is shown as “—”. Definitions and observation periods may differ across platforms.')}</p></div>
    {!rows.length ? <div className="cw-analytics-empty"><BarChart3 aria-hidden="true" /><EmptyState
      title={text(data.jobs.some(job=>job.status==='published')?'当前范围没有发布记录':'从第一条发布结果开始复盘',data.jobs.some(job=>job.status==='published')?'No published records in this range':'Start with your first published result')}
      description={text(data.jobs.some(job=>job.status==='published')?'调整发布时间、平台或关键词，查看其他发布结果。':'作品发布后，这里会汇总表现。先在「我的发布」记录发布结果，再补齐平台指标，就能比较作品和项目。',data.jobs.some(job=>job.status==='published')?'Adjust the period, platform or search to see other results.':'After publishing, record the result and platform metrics to compare releases and projects.')}
      actions={<Link className="ms-button ms-button--secondary ms-button--sm" href="/publishing">{text('前往我的发布','Go to My Publishing')}<ChevronRight aria-hidden="true" /></Link>} /></div> : <>
      <section className="cw-analytics-section">
        <header className="cw-analytics-section__heading"><div><h2>{text('表现对比','Performance comparison')}</h2><p>{text('默认展示全部结果，可选最多 4 项集中比较。','All results shown by default. Select up to 4 to focus your comparison.')}</p></div>
          {comparing.length>0&&<div className="cw-analytics-section__actions"><Button size="sm" variant="secondary" aria-pressed={compareOnly} onClick={()=>setCompareOnly(value=>!value)}>{text(compareOnly?'显示全部':'仅看所选',compareOnly?'Show all':'Only selected')}</Button><Button size="sm" variant="ghost" onClick={resetComparison}><X aria-hidden="true" />{text(`清除对比 · ${comparing.length}` ,`Clear comparison · ${comparing.length}`)}</Button>{onStartReview&&<Button size="sm" variant="primary" onClick={()=>onStartReview([...new Set(comparing.map(row=>row.projectId))])}>{text(`用所选 ${comparing.length} 项发起复盘`,`Review ${comparing.length} selected`)}</Button>}</div>}</header>
        {trackedCount<jobCount&&<div className="cw-analytics-guidance"><strong>{text('发布已有结果，表现数据还未补齐','Published results need metrics')}</strong><p>{text(`当前 ${jobCount-trackedCount} 条发布记录尚无指标。补齐曝光、互动与观察时间后，再比较表现差异。`,`${jobCount-trackedCount} posts have no metrics. Record impressions, engagements and observation time before comparing performance.`)}</p></div>}
        <div className="cw-queue-table cw-analytics-table"><table><thead><tr>
          <th scope="col">{text('比较','Compare')}</th><th scope="col">{text(scope==='work'?'作品':'项目',scope==='work'?'Release':'Project')}</th><th scope="col">{text('指标覆盖','Coverage')}</th><th scope="col">{text('曝光','Impressions')}</th><th scope="col">{text('互动','Engagements')}</th><th scope="col">{text('互动率','Engagement rate')}</th>{view!=='latest'&&<th scope="col" title={text(`同平台、同观察点最近 10 条的中位数；少于 ${minimumBaselineSample} 条不显示`,`Median of the latest 10 posts on the same platform at the same checkpoint; hidden under ${minimumBaselineSample}`)}>{text('相对频道基线','vs channel baseline')}</th>}<th scope="col">{text('明细','Details')}</th>
        </tr></thead><tbody>{shown.map(row=><tr key={row.id} data-selected={selected.includes(row.id)||undefined}>
          <td><input type="checkbox" aria-label={text(`比较 ${row.title}`,`Compare ${row.title}`)} checked={selected.includes(row.id)} disabled={!selected.includes(row.id)&&selected.length>=4}
            onChange={event=>setSelected(values=>event.target.checked?[...values,row.id]:values.filter(id=>id!==row.id))} /></td>
          <th scope="row"><strong>{row.title}</strong><small>{scope==='work'?row.projectTitle:text(`${row.jobs.length} 条平台发布`,`${row.jobs.length} platform posts`)}</small></th>
          <td><Badge tone={row.metrics.length===row.jobs.length?'success':'neutral'}>{row.metrics.length} / {row.jobs.length}</Badge></td>
          <td>{row.metrics.length?<><span>{format(row.impressions)}</span><meter aria-label={text(`${row.title} 曝光`,`${row.title} impressions`)} min={0} max={maxImpressions} value={row.impressions}/></>:'—'}</td>
          <td>{row.metrics.length?format(row.engagements):'—'}</td><td>{row.rate!==null?`${(row.rate*100).toFixed(2)}%`:'—'}</td>{view!=='latest'&&<td>{row.baseline!==null?<Badge tone={row.baseline>=1?'success':'warning'}>{baselineText(row.baseline)}</Badge>:<small>{row.metrics.length?text('基线不足','Thin baseline'):'—'}</small>}</td>}
          <td><Button size="sm" variant="ghost" aria-expanded={detail===row.id} onClick={()=>setDetail(detail===row.id?undefined:row.id)}>{text('查看','View')}<ChevronRight aria-hidden="true" /></Button></td>
        </tr>)}</tbody></table></div>

      </section>
      {current&&<section className="cw-analytics-section" aria-label={text('指标来源明细','Metric source details')}>
        <header className="cw-analytics-section__heading"><div><h2>{current.title}</h2><p>{text('逐条核对平台、观察时间和数据来源。','Check the platform, observation time and source for each post.')}</p></div><Button size="sm" variant="ghost" onClick={()=>setDetail(undefined)}>{text('收起','Close')}</Button></header>
        <ul className="cw-analytics-sources">{current.jobs.map(job=>{const metric=current.metrics.find(item=>item.publishJobId===job.id);return <li key={job.id}>
          <div><strong>{job.platform||job.channel?.platform||text('未标注平台','Unknown platform')} · {job.targetAccount||job.channel?.accountName||text('未标注账号','Unknown account')}</strong><p>{text('发布于','Published')} {date(job.publishedAt!)}</p></div>
          <div>{metric?<><span><Check aria-hidden="true" />{text(`曝光 ${format(metric.impressions)} · 互动 ${format(metric.engagements)}`,`${format(metric.impressions)} impressions · ${format(metric.engagements)} engagements`)}</span><p>{text('观察于','Observed')} {date(metric.snapshotAt)} · {metric.source}</p>{metric.note&&<p>{metric.note}</p>}</>:<><Badge tone="warning">{view==='latest'?text('尚未记录指标','Metrics not recorded'):text(`没有 ${checkpointLabel(view,zh)} 观察`,`No ${checkpointLabel(view,zh)} observation`)}</Badge>{canRecord&&onRecord&&<Button size="sm" variant="ghost" onClick={()=>onRecord({job,checkpoint:view==='latest'?null:view,title:current.title})}>{text('补录','Record')}</Button>}</>}{metric&&canRecord&&onRecord&&<Button size="sm" variant="ghost" onClick={()=>onRecord({job,checkpoint:view==='latest'?null:view,title:current.title})}>{text('录入新观察','New observation')}</Button>}</div>
        </li>;})}</ul>
        <Link href={'/projects?projectId='+encodeURIComponent(current.projectId)}>{text('打开所属项目','Open project')} <ChevronRight aria-hidden="true" /></Link>
      </section>}
    </>}
  </div>;
}
