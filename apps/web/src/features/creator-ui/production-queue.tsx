'use client';

import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { CollectionToolbar } from '../../ui/patterns/collection-toolbar';
import { useState } from 'react';
import { useI18n } from '../../lib/i18n/i18n-provider';
import type { AgentTaskRecord, ContentProjectRecord } from '../../lib/api/client';
import { Badge, Button, Drawer } from '../../ui/primitives';

const statuses = {
  pending: ['等待执行', 'Queued', 'neutral', 'active'],
  claimed: ['已领取', 'Claimed', 'info', 'active'],
  running: ['执行中', 'Running', 'success', 'active'],
  cancel_requested: ['正在取消', 'Cancelling', 'warning', 'active'],
  interrupted: ['执行中断', 'Interrupted', 'warning', 'attention'],
  failed: ['执行失败', 'Failed', 'danger', 'attention'],
  completed: ['已完成', 'Completed', 'success', 'completed'],
  cancelled: ['已取消', 'Cancelled', 'neutral', 'cancelled'],
} as const;
const filters = [
  ['all', '全部', 'All'],
  ['active', '进行中', 'In progress'],
  ['attention', '待处理', 'Needs attention'],
  ['completed', '已完成', 'Completed'],
  ['cancelled', '已取消', 'Cancelled'],
] as const;
const taskNames: Record<string, [string, string]> = {
  mock_media_render: ['测试渲染', 'Test render'],
  local_cli_agent: ['本地助手任务', 'Local agent task'],
  project_copilot: ['作品创作助手', 'Project creation assistant'],
  voiceover: ['生成配音', 'Generate narration'],
  render: ['渲染视频', 'Render video'],
  media_pipeline: ['素材与成品制作', 'Media production'],
  prepared_project_check: ['检查制作工程', 'Check production project'],
};

export function ProductionQueue({ tasks, projects, onRefresh }: { tasks: AgentTaskRecord[]; projects: ContentProjectRecord[]; onRefresh:()=>void }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const text = (cn: string, en: string) => zh ? cn : en;
  const [filter, setFilter] = useState<typeof filters[number][0]>('all');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [project, setProject] = useState('all');
  const [sort, setSort] = useState('recent');
  const [taskId, setTaskId] = useState<string>();
  const task = tasks.find(item => item.id === taskId);
  const titles = new Map(projects.map(project => [project.id, project.title]));
  const counts = { all: tasks.length, active: 0, attention: 0, completed: 0, cancelled: 0 };
  for (const item of tasks) counts[statuses[item.status][3]]++;
  const shown = tasks.filter(item => (filter === 'all' || statuses[item.status][3] === filter) &&
    (kind === 'all' || item.kind === kind) && (project === 'all' || (project === 'none' ? !item.projectId : item.projectId === project)) &&
    [item.id,item.projectId && titles.get(item.projectId),...(taskNames[item.kind]??[item.kind]),...statuses[item.status].slice(0,2),item.failureReason]
      .filter(Boolean).join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => sort === 'oldest' ? a.updatedAt.localeCompare(b.updatedAt) : b.updatedAt.localeCompare(a.updatedAt));
  const projectIds = new Set(tasks.map(item=>item.projectId).filter(Boolean));
  const hasFilters = filter !== 'all' || kind !== 'all' || project !== 'all' || sort !== 'recent' || !!query.trim();


  return <section className="cw-page cw-queue">
    <header className="cw-page-heading"><div>
      <h1>{text('生产任务', 'Production Queue')}</h1>
      <p>{text('在一处查看运行进度、失败原因和产物去向。', 'See execution progress, failure reasons, and outputs in one place.')}</p>
    </div><Button size="sm" variant="secondary" onClick={onRefresh}><RefreshCw aria-hidden="true" />{text('刷新','Refresh')}</Button></header>
    <CollectionToolbar label={text('任务筛选','Task filters')} query={query} onQuery={setQuery}
      placeholder={text('搜索任务、作品、编号或失败原因','Search tasks, projects, IDs or failure reasons')}
      segments={{label:text('任务状态','Task status'),value:filter,onChange:value=>setFilter(value as typeof filter),
        options:filters.map(([value,cn,en])=>({value,label:`${text(cn,en)} ${counts[value]}`}))}}
      selects={[
        {key:'type',label:text('类型','Type'),value:kind,onChange:setKind,searchable:false,options:[{value:'all',label:text('全部类型','All types')},
          ...[...new Set(tasks.map(item=>item.kind))].map(value=>({value,label:text(...(taskNames[value]??[value,value]))}))]},
        {key:'project',label:text('作品','Project'),value:project,onChange:setProject,options:[{value:'all',label:text('全部作品','All projects')},
          {value:'none',label:text('未关联作品','No project')},...projects.filter(item=>projectIds.has(item.id)).map(item=>({value:item.id,label:item.title}))]},
        {key:'sort',label:text('排序','Sort'),value:sort,onChange:setSort,searchable:false,options:[{value:'recent',label:text('最近更新','Recently updated')},{value:'oldest',label:text('最早更新','Oldest updated')}]}
      ]} count={shown.length} countLabel={text(`${shown.length} / ${tasks.length} 个任务`,`${shown.length} / ${tasks.length} tasks`)} hasFilters={hasFilters}
      onReset={()=>{setFilter('all');setKind('all');setProject('all');setSort('recent');setQuery('');}} />

    <div className="cw-queue-table">
      <table>
        <thead><tr>
          <th scope="col">{text('任务 / 作品', 'Task / Project')}</th>
          <th scope="col">{text('执行状态', 'Status')}</th>
          <th scope="col">{text('最近更新', 'Updated')}</th>
          <th scope="col">{text('操作', 'Action')}</th>
        </tr></thead>
        <tbody>{shown.map(item => {
          const [cn, en, tone, group] = statuses[item.status];
          const action = group === 'active' ? text('查看进度', 'View progress') :
            group === 'attention' ? text('查看原因', 'View reason') :
              group === 'completed' ? text('查看产物', 'View outputs') : text('查看详情', 'View details');
          return <tr key={item.id}>
            <td><strong>{text(...(taskNames[item.kind] ?? [item.kind, item.kind]))}</strong><small>{(item.projectId && titles.get(item.projectId)) || text('未关联可见作品', 'No visible project')}</small></td>
            <td><Badge tone={tone}>{text(cn, en)}</Badge></td>
            <td><time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString(locale)}</time></td>
            <td><Button size="sm" variant="secondary" onClick={() => setTaskId(item.id)}>{action}</Button></td>
          </tr>;
        })}</tbody>
      </table>
      {!shown.length && <p className="cw-empty" role="status">{text(tasks.length ? '没有匹配任务，试试其他关键词或清除筛选。' : '暂无生产任务。开始创作后，可以在这里查看执行进度。', tasks.length ? 'No matching tasks. Try another keyword or clear filters.' : 'No production tasks yet. Start a creation to track its progress here.')}</p>}
    </div>
    {task && <Drawer title={text(...(taskNames[task.kind] ?? [task.kind, task.kind]))} isOpen onClose={() => setTaskId(undefined)}>
      <div className="cw-queue-details">
        <Badge tone={statuses[task.status][2]}>{text(statuses[task.status][0], statuses[task.status][1])}</Badge>
        <p><time dateTime={task.updatedAt}>{new Date(task.updatedAt).toLocaleString(locale)}</time></p>
        {task.failureReason && <p>{task.failureReason}</p>}
        {task.leasePhase && <p>{task.leasePhase}</p>}
        <h3>{text('执行记录', 'Execution history')}</h3>
        {task.events?.length ? <ul>{task.events.map(event => <li key={event.id}><time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString(locale)}</time> · {event.message}</li>)}</ul> :
          <p>{text('暂无执行事件。', 'No execution events yet.')}</p>}
        <h3>{text('产物', 'Outputs')}</h3>
        {task.artifacts?.length ? <ul>{task.artifacts.map(artifact => <li key={artifact.id}>{artifact.filename}</li>)}</ul> :
          <p>{text('暂无已登记产物。', 'No registered outputs yet.')}</p>}
        {task.projectId && titles.has(task.projectId) && <Link className="cw-asset-control" href={'/projects?projectId='+task.projectId}>{text('打开作品', 'Open project')}</Link>}
      </div>
    </Drawer>}
  </section>;
}
