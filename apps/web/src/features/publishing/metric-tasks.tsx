'use client';

import Link from 'next/link';
import { CalendarClock } from 'lucide-react';
import type { PublishJobRecord, PublishMetricSnapshotRecord, PublishPackageRecord } from '../../lib/api/client';
import { Badge, Button, EmptyState } from '../../ui/primitives';
import { checkpointLabel, metricTasks, platformOf, type MetricTask } from './review-checkpoints';
import { platformName } from './review-labels';
import type { MetricEntryTarget } from './metric-entry-drawer';

export function MetricTasks({ packages, jobs, metrics, canRecord, zh, onRecord }: {
  packages: PublishPackageRecord[]; jobs: PublishJobRecord[]; metrics: PublishMetricSnapshotRecord[];
  canRecord: boolean; zh: boolean; onRecord: (target: MetricEntryTarget) => void;
}) {
  const text = (cn: string, en: string) => zh ? cn : en;
  const tasks = metricTasks(jobs, metrics);
  const pkgOf = (job: PublishJobRecord) => packages.find((item) => item.id === job.publishPackageId);
  const date = (time: number) => new Date(time).toLocaleString(zh ? 'zh-CN' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const status = (task: MetricTask) => task.state === 'overdue' ? <Badge tone="warning">{text('已逾期', 'Overdue')}</Badge>
    : task.state === 'due' ? <Badge tone="info">{text('待录入', 'Due')}</Badge> : <Badge>{text('从未记录', 'Never recorded')}</Badge>;

  if (!tasks.length) return <div className="cw-analytics-empty"><CalendarClock aria-hidden="true" /><EmptyState
    title={text(jobs.some((job) => job.status === 'published') ? '当前没有待补的观察点' : '还没有已发布的作品', jobs.some((job) => job.status === 'published') ? 'No observations due' : 'Nothing published yet')}
    description={text('每条平台发布会在发布后第 1、3、7 天各生成一个观察点，到期后出现在这里。', 'Each published post gets observations due on day 1, 3 and 7; they appear here when due.')}
    actions={<Link className="ms-button ms-button--secondary ms-button--sm" href="/publishing">{text('前往我的发布', 'Go to My Publishing')}</Link>} /></div>;

  return <section className="cw-analytics-section">
    <div className="cw-analytics-context"><p>{text('只比较同一观察点的累计值，避免把第 1 天和第 7 天放在一起比。每个观察点在窗口关闭前都可以补录；超过第 10 天仍无记录的发布单独列出。',
      'Only same-age cumulative values are compared. Each checkpoint can be recorded until its window closes; posts with no record after day 10 are listed separately.')}</p></div>
    {!canRecord && <p className="cw-analytics-guidance">{text('你的角色可以查看，但录入指标需要所有者、管理员或运营角色。', 'You can view these, but recording metrics requires an owner, admin or operator role.')}</p>}
    <div className="cw-queue-table cw-analytics-table"><table>
      <thead><tr>
        <th scope="col">{text('作品', 'Release')}</th><th scope="col">{text('平台 · 账号', 'Platform · account')}</th>
        <th scope="col">{text('观察点', 'Checkpoint')}</th><th scope="col">{text('状态', 'Status')}</th><th scope="col">{text('截止', 'Closes')}</th><th scope="col"><span className="ms-sr-only">{text('操作', 'Actions')}</span></th>
      </tr></thead>
      <tbody>{tasks.map((task) => { const pkg = pkgOf(task.job); return <tr key={`${task.job.id}:${task.checkpoint}`}>
        <th scope="row"><strong>{pkg?.title ?? task.job.publishPackage.title}</strong><small>{pkg?.project.title ?? ''}</small></th>
        <td>{platformName(platformOf(task.job), zh)} · {task.job.targetAccount || task.job.channel?.accountName || text('未标注账号', 'Unknown account')}</td>
        <td>{task.checkpoint ? checkpointLabel(task.checkpoint, zh) : text('补录最新', 'Latest')}</td>
        <td>{status(task)}</td>
        <td>{task.closesAt ? date(task.closesAt) : '—'}</td>
        <td className="cw-analytics-table__action">{canRecord && <Button size="sm" variant="secondary"
          onClick={() => onRecord({ job: task.job, checkpoint: task.checkpoint, title: pkg?.title ?? task.job.publishPackage.title })}>{text('录入', 'Record')}</Button>}</td>
      </tr>; })}</tbody>
    </table></div>
  </section>;
}
