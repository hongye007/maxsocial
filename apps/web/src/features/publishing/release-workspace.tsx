'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  getCurrentUser, getStoredWorkspaceId, listPublishJobs, listPublishMetricSnapshots, listPublishPackages,
  type PublishJobRecord, type PublishMetricSnapshotRecord, type PublishPackageRecord
} from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Button } from '../../ui/primitives';
import { AnalyticsWorkspace } from './analytics-workspace';
import { EvolutionRulesPanel } from './evolution-rules-panel';
import { latestReviewMetrics } from './analytics-model';
import { WorkHandoffPanel } from './work-handoff-panel';

// metrics: latest per job (publishing view); allMetrics: every observation (analytics checkpoints).
type ReleaseData = { workspaceId: string; role: string; packages: PublishPackageRecord[]; jobs: PublishJobRecord[]; metrics: PublishMetricSnapshotRecord[]; allMetrics: PublishMetricSnapshotRecord[] };
type Stage = 'preparing' | 'publishing' | 'published';
type PlatformRelease = { platform: string; jobs: PublishJobRecord[]; stage: Stage };

function groupPlatforms(pkg: PublishPackageRecord, jobs: PublishJobRecord[]) {
  const byPlatform = new Map<string, PublishJobRecord[]>();
  for (const item of pkg.packageItems) byPlatform.set(item.platform, []);
  for (const job of jobs) {
    const platform = job.platform || job.channel?.platform || (byPlatform.size === 1 ? [...byPlatform.keys()][0] : '');
    byPlatform.set(platform, [...(byPlatform.get(platform) ?? []), job]);
  }
  return [...byPlatform].map(([platform, jobs]): PlatformRelease => ({
    platform, jobs,
    stage: jobs.some(job => job.status === 'publishing') ? 'publishing'
      : jobs.some(job => job.status === 'published') ? 'published' : 'preparing'
  }));
}

export function ReleaseWorkspace({ mode }: { mode: 'publishing' | 'analytics' }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const text = (cn: string, en: string) => zh ? cn : en;
  const [data, setData] = useState<ReleaseData>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh(value => value + 1), []);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const session = await getCurrentUser();
        const workspace = session.workspaces.find(item => item.id === getStoredWorkspaceId()) ?? session.workspaces[0];
        if (!workspace) throw new Error('No workspace');
        const [packages, jobs, metrics] = await Promise.all([
          listPublishPackages(workspace.id, { includeArchived: mode === 'analytics' }),
          listPublishJobs(workspace.id),
          listPublishMetricSnapshots(workspace.id)
        ]);
        if (active) {
          setData({ workspaceId: workspace.id, role: workspace.role, packages, jobs, metrics: latestReviewMetrics(metrics), allMetrics: metrics });
          setError('');
        }
      } catch (error) {
        if (active) setError(error instanceof Error ? error.message : 'Unable to load');
      }
    }
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [mode, refresh]);

  return <section className={"cw-page cw-release" + (mode === 'publishing' ? ' cw-release--publishing' : '')}>
    <header className="cw-page-heading">
      <div><h1>{text(mode === 'publishing' ? '我的发布' : '数据复盘', mode === 'publishing' ? 'My Publishing' : 'Analytics')}</h1>
        <p>{mode === 'publishing' ? text('按作品和平台查看发布设置、进度和结果。', 'View publishing setup, progress and results by release and platform.')
          : text('看清发布表现，核对数据依据，为下一次创作找到方向。', 'Review publishing performance and its evidence to inform your next creation.')}</p></div>
      <Button size="sm" variant="secondary" onClick={() => setRefresh(value => value + 1)}>{text('刷新', 'Refresh')}</Button>
    </header>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">{text('正在加载发布记录…', 'Loading release records…')}</p>}
    {data && (mode === 'publishing' ? <PublishingDirectory data={data} zh={zh} /> : <>
      <EvolutionRulesPanel workspaceId={data.workspaceId} zh={zh} />
      <AnalyticsWorkspace data={{ ...data, metrics: data.allMetrics }} zh={zh} onChanged={reload} />
    </>)}
  </section>;
}

function PublishingDirectory({ data, zh }: { data: ReleaseData; zh: boolean }) {
  const text = (cn: string, en: string) => zh ? cn : en;
  const stages = { preparing: text('准备发布', 'Preparing'), publishing: text('正在发布', 'Publishing'), published: text('已发布', 'Published') };
  const statusLabels = {
    scheduled: text('待发布', 'Scheduled'), publishing: stages.publishing, published: stages.published,
    failed: text('发布失败', 'Failed'), cancelled: text('已取消', 'Cancelled')
  };
  const [stage, setStage] = useState<Stage>('preparing');
  const [open, setOpen] = useState<Record<Stage, boolean>>({ preparing: true, publishing: false, published: false });
  const [search, setSearch] = useState('');
  const [packageId, setPackageId] = useState('');
  const [platform, setPlatform] = useState<string | null>(null);
  const all = data.packages.map(pkg => ({
    pkg, platforms: groupPlatforms(pkg, data.jobs.filter(job => job.publishPackageId === pkg.id))
  }));
  const counts = (value: Stage) => all.filter(item => item.platforms.some(target => target.stage === value) ||
    (!item.platforms.length && value === 'preparing')).length;
  const visible = all.filter(item => item.platforms.some(target => target.stage === stage) ||
    (!item.platforms.length && stage === 'preparing'));
  const selected = visible.find(item => item.pkg.id === packageId) ?? visible[0];
  const targets = selected?.platforms.filter(item => item.stage === stage) ?? [];
  const target = selected?.pkg.id === packageId ? targets.find(item => item.platform === platform) : undefined;
  const [setup, setSetup] = useState(false);
  const platformLabel = (value: string) => value || text('平台待确认', 'Unknown platform');
  function select(id: string, nextPlatform: string | null) {
    setPackageId(id);
    setPlatform(nextPlatform);
    setSetup(false);
  }

  return <>
    <div className="cw-release-toolbar">
      <strong>{text('发布列表', 'Release list')}</strong>
      <h2>{target ? platformLabel(target.platform) : selected?.pkg.title || text('我的发布', 'My Publishing')}</h2>
    </div>
    <div className="cw-release-layout">
      <nav className="cw-release-directory" aria-label={text('发布作品', 'Release directory')}>
        <input className="ms-input" type="search" aria-label={text('搜索发布作品', 'Search releases')}
          placeholder={text('搜索作品', 'Search releases')} value={search} onChange={event => setSearch(event.target.value)} />
        {(Object.keys(stages) as Stage[]).map(value => {
          const items = all.filter(item => (item.platforms.some(target => target.stage === value) ||
            (!item.platforms.length && value === 'preparing')) &&
            (item.pkg.title + item.pkg.project.title).toLocaleLowerCase().includes(search.toLocaleLowerCase()));
          return <section className={'cw-release-group cw-release-group--' + value} key={value} data-open={open[value]}>
            <button className="cw-release-group-title" type="button" aria-expanded={open[value]} onClick={() => {
              setOpen(current => ({ ...current, [value]: !current[value] }));
              setStage(value); select('', null);
            }}>{stages[value]} <span>{counts(value)}</span><span aria-hidden="true">{open[value] ? '⌃' : '⌄'}</span></button>
            {open[value] && <div className="cw-release-group-items">
              {items.map(({pkg, platforms}) => <div key={pkg.id}>
                <button type="button" aria-current={selected?.pkg.id === pkg.id && stage === value ? 'page' : undefined}
                  onClick={() => {setStage(value); select(pkg.id, null);}}>
                  <strong>{pkg.title}</strong><small>{pkg.project.title}</small>
                </button>
                {selected?.pkg.id === pkg.id && stage === value && platforms.filter(item => item.stage === value).map(item =>
                  <button className="cw-release-platform" type="button" key={item.platform}
                    aria-current={target === item ? 'page' : undefined} onClick={() => select(pkg.id, item.platform)}>{platformLabel(item.platform)}</button>)}
              </div>)}
              {!items.length && <p className="cw-empty">{text('暂无作品', 'No releases')}</p>}
            </div>}
          </section>;
        })}
      </nav>
      {selected && <div className="cw-release-content">
        <div className="cw-release-channel-bar">
          <Button size="sm" variant="secondary" onClick={() => setSetup(value => !value)} aria-expanded={setup}>{text('＋ 添加渠道', '+ Add channel')}</Button>
          <div className="cw-release-channel-scroll" role="group" aria-label={text('发布渠道', 'Publishing channels')}>
            {selected.platforms.map(item => <Button key={item.platform} size="sm" variant="ghost"
              aria-pressed={target?.platform === item.platform} onClick={() => {
                setStage(item.stage); setOpen(current => ({...current, [item.stage]:true})); select(selected.pkg.id, item.platform);
              }}>{platformLabel(item.platform)}</Button>)}
          </div>
        </div>
        <p>{selected.pkg.project.title} · {stages[stage]}</p>
        {!target && targets.map(item => <div className="cw-record" key={item.platform}>
          <Button size="sm" variant="secondary" onClick={() => select(selected.pkg.id, item.platform)}>{platformLabel(item.platform)}</Button>
          {' '}{item.jobs.length ? item.jobs.map(job => statusLabels[job.status]).join(' · ') : stages.preparing}
        </div>)}
        {target && <>
          {selected.pkg.packageItems.filter(item => item.platform === target.platform).map(item =>
            <details key={item.variantId}><summary>{text('发布文案', 'Release copy')} · {item.title}</summary><p className="cw-release-copy">{item.body}</p></details>)}
          {target.jobs.map(job => {
            const metrics = data.metrics.find(item => item.publishJobId === job.id);
            return <article className="cw-record" key={job.id}>
              <Badge tone={job.status === 'published' ? 'success' : job.status === 'failed' ? 'danger' : 'neutral'}>{statusLabels[job.status]}</Badge>
              <p>{job.targetAccount || job.channel?.accountName || text('未选择账号', 'No account selected')}</p>
              <p>{job.publishedAt ? text('实际发布', 'Published') : text('最近更新', 'Updated')} · {new Date(job.publishedAt ?? job.updatedAt).toLocaleString()}</p>
              {job.failureReason && <p>{job.failureReason}</p>}
              {job.manualNote && <p>{job.manualNote}</p>}
              {job.releaseUrl && /^https?:\/\//i.test(job.releaseUrl) && <a href={job.releaseUrl} target="_blank" rel="noreferrer">{text('查看平台发布记录', 'View platform post')}</a>}
              {job.status === 'published' && <p>{metrics ? text(`曝光 ${metrics.impressions} · 互动 ${metrics.engagements}`, `${metrics.impressions} impressions · ${metrics.engagements} engagements`)
                : text('暂无已记录指标。', 'No recorded metrics.')}</p>}
            </article>;
          })}
        </>}
        {stage === 'preparing' && selected.pkg.status === 'ready' && <Button size="sm" variant="secondary" onClick={() => setSetup(value => !value)} aria-expanded={setup}>{text('发布设置与交接', 'Publishing setup and handoff')}</Button>}
        {setup && <WorkHandoffPanel key={selected.pkg.id} workspaceId={data.workspaceId} packageId={selected.pkg.id} />}
        {stage === 'published' && <Link href={'/analytics?work='+encodeURIComponent(selected.pkg.id)}>{text('查看数据复盘', 'View analytics')}</Link>}
        <p><Link href={'/projects?projectId='+encodeURIComponent(selected.pkg.projectId)}>{text('打开所属项目', 'Open project')}</Link></p>
      </div>}
    </div>
  </>;
}
