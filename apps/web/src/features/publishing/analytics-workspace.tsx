'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PublishJobRecord, PublishMetricSnapshotRecord, PublishPackageRecord } from '../../lib/api/client';
import { AnalyticsReview } from './analytics-review';
import { FeedbackReviews } from './feedback-reviews';
import { MetricEntryDrawer, type MetricEntryTarget } from './metric-entry-drawer';
import { MetricTasks } from './metric-tasks';
import { metricTasks } from './review-checkpoints';

type Tab = 'tasks' | 'compare' | 'reviews';
export type AnalyticsData = { workspaceId: string; role: string; packages: PublishPackageRecord[]; jobs: PublishJobRecord[]; metrics: PublishMetricSnapshotRecord[] };

/** Data review: record due observations → compare at the same age → decide and propose the next round. */
export function AnalyticsWorkspace({ data, zh, onChanged }: { data: AnalyticsData; zh: boolean; onChanged: () => void }) {
  const text = (cn: string, en: string) => zh ? cn : en;
  const pending = metricTasks(data.jobs, data.metrics).filter((task) => task.state !== 'untracked').length;
  const [tab, setTab] = useState<Tab>(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('work') ? 'compare' : pending ? 'tasks' : 'compare');
  const [target, setTarget] = useState<MetricEntryTarget | null>(null);
  const [preselect, setPreselect] = useState<string[]>([]);
  const [composeNonce, setComposeNonce] = useState(0);
  const [notice, setNotice] = useState('');
  const canRecord = ['owner', 'admin', 'operator'].includes(data.role);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 4000); return () => window.clearTimeout(timer); }, [notice]);
  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: 'tasks', label: text('待补数据', 'Due metrics'), count: pending },
    { id: 'compare', label: text('表现对比', 'Performance') },
    { id: 'reviews', label: text('复盘记录', 'Reviews') }
  ];
  const changed = useCallback(() => onChanged(), [onChanged]);

  return <div className="cw-analytics">
    <div className="cw-analytics-tabs" role="tablist" aria-label={text('数据复盘', 'Analytics')}>
      {tabs.map((item, index) => <button key={item.id} type="button" role="tab" id={`analytics-tab-${item.id}`} aria-controls="analytics-panel"
        aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} onClick={() => { if (item.id !== 'reviews') setComposeNonce(0); setTab(item.id); }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
          setTab(next.id); document.getElementById(`analytics-tab-${next.id}`)?.focus();
        }}>{item.label}{item.count ? <span className="cw-analytics-tabs__count">{item.count}</span> : null}</button>)}
    </div>
    {notice && <p className="cw-review-message" role="status">{notice}</p>}
    <div id="analytics-panel" role="tabpanel" aria-labelledby={`analytics-tab-${tab}`}>
      {tab === 'tasks' && <MetricTasks packages={data.packages} jobs={data.jobs} metrics={data.metrics} canRecord={canRecord} zh={zh} onRecord={setTarget} />}
      {tab === 'compare' && <AnalyticsReview data={data} zh={zh} canRecord={canRecord} onRecord={setTarget}
        onStartReview={(projectIds) => { setPreselect(projectIds); setComposeNonce((value) => value + 1); setTab('reviews'); }} />}
      {tab === 'reviews' && <FeedbackReviews workspaceId={data.workspaceId} zh={zh} preselect={preselect} composeNonce={composeNonce} onChanged={changed} />}
    </div>
    <MetricEntryDrawer workspaceId={data.workspaceId} target={target} zh={zh} onClose={() => setTarget(null)}
      onSaved={(message) => { setTarget(null); setNotice(message); onChanged(); }} />
  </div>;
}
