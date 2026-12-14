'use client';

import Link from 'next/link';
import { ChevronLeft, ChevronRight, RefreshCw, Search, X } from 'lucide-react';
import { CollectionToolbar } from '../../ui/patterns/collection-toolbar';
import { useEffect, useMemo, useState } from 'react';
import type { ComponentProps, FormEvent, ReactNode } from 'react';

import {
  ApiError,
  createPublishJob,
  getCurrentUser,
  getStoredWorkspaceId,
  getPublishingCalendar,
  listChannels,
  listPublishJobs,
  listPublishPackages,
  runPublishJobExternalDelivery,
  runPublishJobProviderPreflight,
  updatePublishJob,
  type ChannelRecord,
  type PublishingCalendarRecord,
  type PublishJobRecord,
  type PublishPackageRecord
} from '../../lib/api/client';
import { getRuntimeLocale, t, type MessageKey } from '../../lib/i18n';
import { Badge, Button, Drawer, EmptyState, Input, Select, Skeleton } from '../../ui/primitives';

type BadgeTone = ComponentProps<typeof Badge>['tone'];
type CalendarView = 'day' | 'week' | 'month' | 'list';
type JobFilter = 'visible' | 'all' | PublishJobRecord['status'];

type CalendarState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | {
      status: 'ready';
      calendar: PublishingCalendarRecord;
      channels: ChannelRecord[];
      jobs: PublishJobRecord[];
      packages: PublishPackageRecord[];
      workspaceId: string;
    }
  | { status: 'error'; message: string };

type ScheduleDrawerState =
  | { mode: 'create'; isOpen: true }
  | { mode: 'reschedule'; isOpen: true; job: PublishJobRecord }
  | { isOpen: false };

export function CalendarPage({ embedded = false }: { embedded?: boolean } = {}) {
  const [state, setState] = useState<CalendarState>({ status: 'loading' });
  const [activeView, setActiveView] = useState<CalendarView>('month');
  const [selectedDate, setSelectedDate] = useState(toDateKey(new Date()));
  const [jobFilter, setJobFilter] = useState<JobFilter>('visible');
  const [searchQuery, setSearchQuery] = useState('');
  const [drawer, setDrawer] = useState<ScheduleDrawerState>({ isOpen: false });
  const [actionError, setActionError] = useState<string | null>(null);
  const [actingJobId, setActingJobId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    void loadCalendar();
  }, []);

  async function loadCalendar() {
    try {
      setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
      const session = await getCurrentUser();
      const workspaceId = (session.workspaces.find(item => item.id === getStoredWorkspaceId()) ?? session.workspaces[0])?.id;

      if (!workspaceId) {
        setState({ status: 'error', message: t('calendar.error.noWorkspace') });
        return;
      }

      const [calendar, jobs, packages, channels] = await Promise.all([
        getPublishingCalendar(workspaceId),
        listPublishJobs(workspaceId),
        listPublishPackages(workspaceId),
        listChannels(workspaceId)
      ]);

      setState({ status: 'ready', calendar, channels, jobs, packages, workspaceId });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setState({ status: 'anonymous' });
        return;
      }

      setState({
        status: 'error',
        message: caught instanceof Error ? caught.message : t('calendar.error.loadFailed')
      });
    }
  }

  async function handleRefresh() {
    setIsRefreshing(true);
    setActionError(null);
    try {
      await loadCalendar();
    } finally {
      setIsRefreshing(false);
    }
  }

  async function handleSchedule(input: ScheduleFormInput) {
    if (state.status !== 'ready') {
      return;
    }

    setActionError(null);

    try {
      const scheduledFor = createScheduledFor(input.date, input.time);
      if (drawer.isOpen && drawer.mode === 'reschedule') {
        setActingJobId(drawer.job.id);
        await updatePublishJob(state.workspaceId, drawer.job.id, { scheduledFor });
      } else {
        await createPublishJob({
          workspaceId: state.workspaceId,
          publishPackageId: input.publishPackageId,
          ...(input.channelId ? { channelId: input.channelId } : {}),
          scheduledFor,
          runImmediately: false
        });
      }

      setDrawer({ isOpen: false });
      await loadCalendar();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('calendar.error.scheduleFailed'));
    } finally {
      setActingJobId(null);
    }
  }

  async function handlePublish(job: PublishJobRecord) {
    if (state.status !== 'ready') {
      return;
    }

    setActionError(null);
    setActingJobId(job.id);

    try {
      await runPublishJobProviderPreflight(state.workspaceId, job.id);
      await runPublishJobExternalDelivery(state.workspaceId, job.id, {
        note: 'Triggered from publishing calendar action.'
      });
      await loadCalendar();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('calendar.error.publishFailed'));
    } finally {
      setActingJobId(null);
    }
  }

  async function handleCancel(job: PublishJobRecord) {
    if (state.status !== 'ready') {
      return;
    }

    setActionError(null);
    setActingJobId(job.id);

    try {
      await updatePublishJob(state.workspaceId, job.id, { cancel: true });
      await loadCalendar();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : t('calendar.error.cancelFailed'));
    } finally {
      setActingJobId(null);
    }
  }

  const readyPackages = state.status === 'ready' ? state.packages.filter((item) => item.status === 'ready') : [];
  const hasActiveFilters = jobFilter !== 'visible' || searchQuery.trim().length > 0;
  const packageProjectMap = useMemo(() => {
    const map = new Map<string, string>();
    if (state.status === 'ready') {
      for (const pkg of state.packages) map.set(pkg.id, pkg.projectId);
    }
    return map;
  }, [state]);

  const deduplicateCalendarJobs = (list: PublishJobRecord[]) => {
    if (jobFilter !== 'visible') return list;
    const filtered = list.filter((job) => job.provider !== 'project_release_hold');
    const newestFirst = [...filtered].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const seenUnpublished = new Set<string>();
    const kept: PublishJobRecord[] = [];
    for (const job of newestFirst) {
      if (job.status === 'published' && job.releaseUrl) {
        kept.push(job);
        continue;
      }
      const projectId = packageProjectMap.get(job.publishPackageId) ?? job.publishPackageId;
      const platform = job.platform ?? job.channel?.platform ?? 'unknown';
      const dedupeKey = `${projectId}:${platform}`;
      if (seenUnpublished.has(dedupeKey)) continue;
      seenUnpublished.add(dedupeKey);
      kept.push(job);
    }
    return kept.sort(compareJobsAsc);
  };

  const visibleJobs = useMemo(
    () =>
      state.status === 'ready'
        ? deduplicateCalendarJobs(state.jobs.filter((job) => matchesJobFilters(job, jobFilter, searchQuery)))
        : [],
    [jobFilter, packageProjectMap, searchQuery, state]
  );
  const dayMap = useMemo(() => {
    if (state.status !== 'ready') {
      return new Map<string, PublishJobRecord[]>();
    }

    const fromCalendar = new Map<string, PublishJobRecord[]>();

    for (const job of visibleJobs) {
      const date = toDateKey(new Date(job.scheduledFor));
      if (!fromCalendar.has(date)) {
        fromCalendar.set(date, []);
      }
      const list = fromCalendar.get(date);
      if (list && !list.some((item) => item.id === job.id)) {
        list.push(job);
        list.sort(compareJobsAsc);
      }
    }

    return fromCalendar;
  }, [state, visibleJobs]);
  const visibleDays = useMemo(() => getVisibleDays(activeView, selectedDate), [activeView, selectedDate]);
  const selectedJobs = dayMap.get(selectedDate) ?? [];
  const summary = state.status === 'ready'
    ? summarizeJobs(jobFilter === 'visible' ? visibleJobs : state.jobs)
    : null;

  return (
    <div className={embedded ? 'ms-calendar-page ms-calendar-page--embedded' : 'ms-calendar-page'}>
      {!embedded ? (
        <CalendarHero
          actions={
            <Button size="sm" isLoading={isRefreshing} onClick={() => void handleRefresh()} variant="secondary">
              <RefreshCw aria-hidden="true" />
              {t('calendar.action.refresh')}
            </Button>
          }
          summary={summary}
          status={<CalendarHeaderStatus state={state} />}
        />
      ) : null}

      {state.status === 'loading' ? <LoadingCalendar /> : null}
      {state.status === 'anonymous' ? <AnonymousCalendar /> : null}
      {state.status === 'error' ? <ErrorCalendar message={state.message} /> : null}
      {state.status === 'ready' ? (
        <>
          {actionError ? <p className="ms-inline-error">{actionError}</p> : null}
          <CalendarToolbar
            activeView={activeView}
            embedded={embedded}
            isRefreshing={isRefreshing}
            jobFilter={jobFilter}
            onFilterChange={setJobFilter}
            onRefresh={() => void handleRefresh()}
            onSearchChange={setSearchQuery}
            onToday={() => setSelectedDate(toDateKey(new Date()))}
            onDateChange={setSelectedDate}
            count={visibleJobs.length}
            summary={summary}
            total={state.jobs.length}
            onViewChange={setActiveView}
            searchQuery={searchQuery}
            selectedDate={selectedDate}
          />
          {visibleJobs.length === 0 ? (
            <CalendarNoResults hasFilters={hasActiveFilters} />
          ) : null}

          {activeView === 'list' ? (
            <CalendarList
              actingJobId={actingJobId}
              jobs={visibleJobs}
              onCancel={handleCancel}
              onPublish={handlePublish}
              onReschedule={(job) => setDrawer({ mode: 'reschedule', isOpen: true, job })}
            />
          ) : (
            <div className="ms-calendar-workbench">
              <CalendarGrid
                activeView={activeView}
                dayMap={dayMap}
                embedded={embedded}
                onSelectDate={setSelectedDate}
                selectedDate={selectedDate}
                visibleDays={visibleDays}
                visibleMonth={selectedDate.slice(0, 7)}
              />
              <SelectedDayPanel
                actingJobId={actingJobId}
                jobs={selectedJobs}
                onCancel={handleCancel}
                onPublish={handlePublish}
                onReschedule={(job) => setDrawer({ mode: 'reschedule', isOpen: true, job })}
                selectedDate={selectedDate}
              />
            </div>
          )}

          <Drawer
            description={
              drawer.isOpen && drawer.mode === 'reschedule'
                ? t('calendar.drawer.rescheduleDescription')
                : t('calendar.drawer.description')
            }
            isOpen={drawer.isOpen}
            onClose={() => setDrawer({ isOpen: false })}
            title={drawer.isOpen && drawer.mode === 'reschedule' ? t('calendar.drawer.rescheduleTitle') : t('calendar.drawer.title')}
          >
            <ScheduleForm
              channels={state.channels}
              initialDate={
                drawer.isOpen && drawer.mode === 'reschedule'
                  ? toDateKey(new Date(drawer.job.scheduledFor))
                  : selectedDate
              }
              initialTime={
                drawer.isOpen && drawer.mode === 'reschedule'
                  ? toTimeValue(new Date(drawer.job.scheduledFor))
                  : getDefaultScheduleTime()
              }
              isReschedule={drawer.isOpen && drawer.mode === 'reschedule'}
              onCancel={() => setDrawer({ isOpen: false })}
              onSubmit={handleSchedule}
              packages={readyPackages}
              selectedJob={drawer.isOpen && drawer.mode === 'reschedule' ? drawer.job : null}
            />
          </Drawer>
        </>
      ) : null}
    </div>
  );
}

function CalendarHero({
  actions,
  status,
  summary
}: {
  actions: ReactNode;
  status: ReactNode;
  summary: (Record<PublishJobRecord['status'], number> & { total: number }) | null;
}) {
  return (
    <header className="ms-calendar-hero">
      <div className="ms-calendar-hero__title">
        <h1>{t('calendar.header.title')}</h1>
        {status}
      </div>
      <div className="ms-calendar-hero__actions">{actions}</div>
      {summary ? <CalendarSummary summary={summary} /> : null}
    </header>
  );
}

function CalendarHeaderStatus({ state }: { state: CalendarState }) {
  if (state.status === 'ready') {
    return <Badge tone="success">{t('calendar.status.connected')}</Badge>;
  }

  if (state.status === 'anonymous') {
    return <Badge tone="warning">{t('dashboard.status.signInRequired')}</Badge>;
  }

  if (state.status === 'error') {
    return <Badge tone="danger">{t('dashboard.status.apiIssue')}</Badge>;
  }

  return <Badge tone="neutral">{t('common.loading')}</Badge>;
}

function LoadingCalendar() {
  return (
    <section className="ms-section">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </section>
  );
}

function AnonymousCalendar() {
  return (
    <EmptyState
      title={t('calendar.authRequired.title')}
      description={t('calendar.authRequired.description')}
      actions={
        <Button variant="primary" onClick={() => (window.location.href = '/login')}>
          {t('auth.login.submit')}
        </Button>
      }
    />
  );
}

function ErrorCalendar({ message }: { message: string }) {
  return (
    <EmptyState title={t('calendar.error.title')} description={t('calendar.error.loadFailed')}>
      <p className="ms-inline-error">{message}</p>
    </EmptyState>
  );
}

function CalendarSummary({
  summary
}: {
  summary: Record<PublishJobRecord['status'], number> & { total: number };
}) {
  const cards = [
    { key: 'total', label: t('calendar.metric.total'), tone: 'neutral', value: summary.total },
    { key: 'scheduled', label: t('calendar.metric.scheduled'), tone: 'warning', value: summary.scheduled },
    { key: 'published', label: t('calendar.metric.published'), tone: 'success', value: summary.published },
    { key: 'failed', label: t('calendar.metric.failed'), tone: 'danger', value: summary.failed }
  ] as const;

  return (
    <div className="ms-calendar-stats" aria-label={t('calendar.stats.label')}>
      {cards.map((card) => (
        <CalendarStatBubble key={card.key} label={card.label} tone={card.tone} value={String(card.value)} />
      ))}
    </div>
  );
}

function CalendarToolbar({activeView, embedded, isRefreshing, jobFilter, onFilterChange, onRefresh, onSearchChange, onToday, onViewChange, onDateChange, searchQuery, selectedDate, count, summary, total}: {
  activeView: CalendarView; embedded?: boolean; isRefreshing?: boolean; jobFilter: JobFilter;
  onFilterChange: (filter: JobFilter) => void; onRefresh?: () => void; onSearchChange: (query: string) => void;
  onToday: () => void; onViewChange: (view: CalendarView) => void;
  onDateChange: (date: string) => void; searchQuery: string; selectedDate: string; count: number;
  summary?: (Record<PublishJobRecord['status'], number> & { total: number }) | null; total: number;
}) {
  const views: CalendarView[] = ['month', 'week', 'day', 'list'];
  const filters: JobFilter[] = ['visible', 'all', 'scheduled', 'publishing', 'published', 'failed', 'cancelled'];
  const summaryPills = summary ? [
    { key: 'visible' as JobFilter, label: t('calendar.metric.total'), tone: 'neutral', value: summary.total },
    { key: 'scheduled' as JobFilter, label: t('calendar.metric.scheduled'), tone: 'warning', value: summary.scheduled },
    ...(summary.publishing > 0 ? [{ key: 'publishing' as JobFilter, label: jobFilterLabel('publishing'), tone: 'neutral', value: summary.publishing }] : []),
    { key: 'published' as JobFilter, label: t('calendar.metric.published'), tone: 'success', value: summary.published },
    { key: 'failed' as JobFilter, label: t('calendar.metric.failed'), tone: 'danger', value: summary.failed },
    ...(summary.cancelled > 0 ? [{ key: 'cancelled' as JobFilter, label: jobFilterLabel('cancelled'), tone: 'neutral', value: summary.cancelled }] : [])
  ] : [];
  const hasFilters = jobFilter !== 'visible' || !!searchQuery.trim();
  const countLabel = t('calendar.filter.matches').replace('{count}', String(count)).replace('{total}', String(total));
  function move(direction: number) {
    const date = new Date(`${selectedDate}T00:00:00`);
    if (activeView === 'month' || activeView === 'list') { date.setDate(1); date.setMonth(date.getMonth() + direction); }
    else date.setDate(date.getDate() + direction * (activeView === 'week' ? 7 : 1));
    onDateChange(toDateKey(date));
  }
  return <section className="ms-calendar-controls" aria-label={t('calendar.toolbar.label')}>
    <div className="ms-calendar-navigation">
      <div className="ms-calendar-navigation__date" hidden={activeView === 'list'}>
        <Button size="sm" variant="secondary" aria-label={t('calendar.action.previous')} onClick={() => move(-1)}><ChevronLeft aria-hidden="true" /></Button>
        <strong>{new Intl.DateTimeFormat(getRuntimeLocale(), {year:'numeric',month:'long', ...(activeView === 'day' || activeView === 'week' ? {day:'numeric'} : {})}).format(new Date(`${selectedDate}T00:00:00`))}</strong>
        <Button size="sm" variant="secondary" aria-label={t('calendar.action.next')} onClick={() => move(1)}><ChevronRight aria-hidden="true" /></Button>
        <Button onClick={onToday} size="sm" variant="ghost">{t('calendar.action.today')}</Button>
      </div>
      <div className="ms-calendar-navigation__right">
        <div className="cw-asset-toolbar__segments" role="group" aria-label={t('calendar.view.label')}>
          {views.map(view => <button aria-pressed={activeView === view} key={view} onClick={() => onViewChange(view)} type="button">{calendarViewLabel(view)}</button>)}
        </div>
        {embedded && onRefresh ? (
          <Button size="sm" variant="ghost" isLoading={isRefreshing} onClick={onRefresh} aria-label={t('calendar.action.refresh')}>
            <RefreshCw aria-hidden="true" />
            <span>{t('calendar.action.refresh')}</span>
          </Button>
        ) : null}
      </div>
    </div>
    {embedded ? (
      <div className="ms-calendar-embedded-filters">
        {summaryPills.length > 0 ? (
          <div className="ms-calendar-summary-pills" role="group" aria-label={t('calendar.stats.label')}>
            {summaryPills.map((pill) => {
              const active = jobFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  className="ms-calendar-summary-pill"
                  data-tone={pill.tone}
                  aria-pressed={active}
                  onClick={() => onFilterChange(active && pill.key !== 'visible' ? 'visible' : pill.key)}
                >
                  <span className="ms-calendar-summary-pill__dot" aria-hidden="true" />
                  <span>{pill.label}</span>
                  <strong>{pill.value}</strong>
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="ms-calendar-embedded-filters__right">
          <label className="ms-calendar-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={t('calendar.filter.searchPlaceholder')}
              aria-label={t('calendar.filter.searchPlaceholder')}
            />
            {searchQuery ? (
              <button type="button" className="ms-calendar-search__clear" onClick={() => onSearchChange('')} aria-label={t('assets.filters.reset')}>
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </label>
          {hasFilters ? (
            <Button size="sm" variant="ghost" onClick={() => { onFilterChange('visible'); onSearchChange(''); }}>
              {t('assets.filters.reset')}
            </Button>
          ) : null}
          <span className="ms-calendar-embedded-filters__count">{countLabel}</span>
        </div>
      </div>
    ) : (
      <CollectionToolbar label={t('calendar.toolbar.label')} query={searchQuery} onQuery={onSearchChange}
        placeholder={t('calendar.filter.searchPlaceholder')} count={count}
        countLabel={countLabel}
        hasFilters={hasFilters} onReset={() => {onFilterChange('visible');onSearchChange('');}}
        selects={[{key:'status',label:t('calendar.filter.status'),value:jobFilter,searchable:false,
          options:filters.map(value=>({value,label:jobFilterLabel(value)})),onChange:value=>onFilterChange(value as JobFilter)}]} />
    )}
  </section>;
}

function CalendarGrid({
  activeView,
  dayMap,
  embedded,
  onSelectDate,
  selectedDate,
  visibleDays,
  visibleMonth
}: {
  activeView: CalendarView;
  dayMap: Map<string, PublishJobRecord[]>;
  embedded?: boolean;
  onSelectDate: (date: string) => void;
  selectedDate: string;
  visibleDays: string[];
  visibleMonth: string;
}) {
  return (
    <section className={embedded ? 'ms-section ms-calendar-grid-section--embedded' : 'ms-section'} aria-label={t('calendar.grid.title')}>
      {!embedded ? (
        <div className="ms-section__header">
          <div>
            <h2 id="calendar-grid-heading">{t('calendar.grid.title')}</h2>
            <p>{activeView === 'month' ? t('calendar.grid.monthDescription') : t('calendar.grid.rangeDescription')}</p>
          </div>
        </div>
      ) : null}
      <div className="ms-calendar-grid" data-view={activeView}>
        {activeView === 'month'
          ? getWeekdayLabels().map((label) => (
              <span className="ms-calendar-grid__weekday" key={label}>
                {label}
              </span>
            ))
          : null}
        {visibleDays.map((date) => {
          const jobs = dayMap.get(date) ?? [];
          const isSelected = selectedDate === date;

          return (
            <button
              aria-pressed={isSelected}
              aria-label={`${formatDateLabel(date)} · ${jobs.length} ${t('calendar.grid.jobs')}`}
              className="ms-calendar-day"
              data-has-jobs={jobs.length > 0 ? 'true' : 'false'}
              data-muted={activeView === 'month' && !date.startsWith(visibleMonth) ? 'true' : 'false'}
              data-today={date === toDateKey(new Date()) ? 'true' : 'false'}
              key={date}
              onClick={() => onSelectDate(date)}
              type="button"
            >
              <span className="ms-calendar-day__topline">
                <span className="ms-calendar-day__date">{formatDayNumber(date)}</span>
                {date === toDateKey(new Date()) ? <span>{t('calendar.grid.today')}</span> : null}
              </span>
              <strong>{formatShortDate(date)}</strong>
              <span className="ms-calendar-day__counts">
                {jobs.length > 0
                  ? `${jobs.length} ${t('calendar.grid.jobs')}`
                  : t('calendar.grid.empty')}
              </span>
              <span className="ms-calendar-day__jobs">
                {jobs.slice(0, 3).map((job) => (
                  <span className="ms-calendar-pill" data-status={job.status} key={job.id}>
                    {formatTime(job.scheduledFor)} · {job.publishPackage.title}
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function SelectedDayPanel({
  actingJobId,
  jobs,
  onCancel,
  onPublish,
  onReschedule,
  selectedDate
}: {
  actingJobId: string | null;
  jobs: PublishJobRecord[];
  onCancel: (job: PublishJobRecord) => void;
  onPublish: (job: PublishJobRecord) => void;
  onReschedule: (job: PublishJobRecord) => void;
  selectedDate: string;
}) {
  const firstJob = jobs[0];

  return (
    <section className="ms-section" aria-labelledby="calendar-selected-day-heading">
      <div className="ms-section__header">
        <div>
          <h2 id="calendar-selected-day-heading">{t('calendar.day.title')}</h2>
          <p>{formatDateLabel(selectedDate)}</p>
        </div>
        <Badge tone={jobs.length > 0 ? 'info' : 'neutral'}>
          {jobs.length} {t('calendar.grid.jobs')}
        </Badge>
      </div>
      <div className="ms-calendar-day-brief">
        {firstJob ? (
          <>
            <span>{t('calendar.day.nextJob')}</span>
            <strong>{formatTime(firstJob.scheduledFor)} · {firstJob.publishPackage.title}</strong>
          </>
        ) : (
          <>
            <span>{t('calendar.day.noSchedule')}</span>
            <strong>{t('calendar.day.noScheduleHint')}</strong>
          </>
        )}
      </div>
      <DayTimeline
        actingJobId={actingJobId}
        jobs={jobs}
        onCancel={onCancel}
        onPublish={onPublish}
        onReschedule={onReschedule}
      />
    </section>
  );
}

function CalendarNoResults({ hasFilters }: { hasFilters: boolean }) {
  if (!hasFilters) {
    return null;
  }

  return (
    <div className="ms-calendar-filter-note" role="status">
      <strong>{t('calendar.filter.noResultsTitle')}</strong>
      <span>{t('calendar.filter.noResultsDescription')}</span>
    </div>
  );
}


function DayTimeline({
  actingJobId,
  jobs,
  onCancel,
  onPublish,
  onReschedule
}: {
  actingJobId: string | null;
  jobs: PublishJobRecord[];
  onCancel: (job: PublishJobRecord) => void;
  onPublish: (job: PublishJobRecord) => void;
  onReschedule: (job: PublishJobRecord) => void;
}) {
  const jobsByHour = new Map<number, PublishJobRecord[]>();
  const hoursWithJobs = jobs.map((job) => new Date(job.scheduledFor).getHours());
  const firstHour = hoursWithJobs.length > 0 ? Math.min(...hoursWithJobs, 8) : 8;
  const lastHour = hoursWithJobs.length > 0 ? Math.max(...hoursWithJobs, 22) : 22;
  const hours = Array.from({ length: lastHour - firstHour + 1 }, (_, index) => firstHour + index);

  for (const job of jobs) {
    const hour = new Date(job.scheduledFor).getHours();
    const hourJobs = jobsByHour.get(hour) ?? [];
    hourJobs.push(job);
    jobsByHour.set(hour, hourJobs);
  }

  return (
    <div className="ms-calendar-timeline" aria-label={t('calendar.day.timelineLabel')}>
      {hours.map((hour) => {
        const hourJobs = jobsByHour.get(hour) ?? [];

        return (
          <div className="ms-calendar-hour" key={hour}>
            <time className="ms-calendar-hour__time" dateTime={`${String(hour).padStart(2, '0')}:00`}>
              {String(hour).padStart(2, '0')}:00
            </time>
            <div className="ms-calendar-hour__slot">
              {hourJobs.length > 0 ? (
                [...hourJobs].sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor)).map((job) => (
                  <article className="ms-calendar-publish-card" data-status={job.status} key={job.id}>
                    <div className="ms-calendar-publish-card__body">
                      <div className="ms-calendar-publish-card__meta">
                        <span>{formatTime(job.scheduledFor)}</span>
                        <Badge tone={publishJobTone(job.status)}>{calendarJobStatus(job)}</Badge>
                      </div>
                      <h3>{job.publishPackage.title}</h3>
                      <p>{calendarJobChannel(job)}</p>
                      {job.failureReason ? <p className="ms-inline-error">{job.failureReason}</p> : null}
                    </div>
                    <div className="ms-calendar-publish-card__actions">
                      <JobActions
                        actingJobId={actingJobId}
                        job={job}
                        onCancel={onCancel}
                        onPublish={onPublish}
                        onReschedule={onReschedule}
                      />
                    </div>
                  </article>
                ))
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CalendarList({
  actingJobId,
  jobs,
  onCancel,
  onPublish,
  onReschedule
}: {
  actingJobId: string | null;
  jobs: PublishJobRecord[];
  onCancel: (job: PublishJobRecord) => void;
  onPublish: (job: PublishJobRecord) => void;
  onReschedule: (job: PublishJobRecord) => void;
}) {
  return (
    <section className="ms-section" aria-labelledby="calendar-list-heading">
      <div className="ms-section__header">
        <div>
          <h2 id="calendar-list-heading">{t('calendar.list.title')}</h2>
          <p>{t('calendar.list.description')}</p>
        </div>
      </div>
      {jobs.length > 0 ? (
        <JobList
          actingJobId={actingJobId}
          jobs={jobs}
          onCancel={onCancel}
          onPublish={onPublish}
          onReschedule={onReschedule}
          table
        />
      ) : (
        <EmptyState
          title={t('calendar.list.emptyTitle')}
          description={t('calendar.list.emptyDescription')}
        />
      )}
    </section>
  );
}

function JobList({
  actingJobId,
  jobs,
  onCancel,
  onPublish,
  onReschedule,
  table = false
}: {
  actingJobId: string | null;
  jobs: PublishJobRecord[];
  onCancel: (job: PublishJobRecord) => void;
  onPublish: (job: PublishJobRecord) => void;
  onReschedule: (job: PublishJobRecord) => void;
  table?: boolean;
}) {
  if (table) {
    return (
      <div className="ms-table-shell">
        <div className="ms-data-table ms-data-table--calendar-jobs" role="table">
          <div className="ms-data-table__row ms-data-table__row--head" role="row">
            <span role="columnheader">{t('calendar.table.job')}</span>
            <span role="columnheader">{t('calendar.table.channel')}</span>
            <span role="columnheader">{t('calendar.table.schedule')}</span>
            <span role="columnheader">{t('calendar.table.status')}</span>
            <span role="columnheader">{t('calendar.table.actions')}</span>
          </div>
          {jobs.map((job) => (
            <div className="ms-data-table__row" role="row" key={job.id}>
              <strong role="cell">{job.publishPackage.title}</strong>
              <span role="cell">{calendarJobChannel(job)}</span>
              <span role="cell">{formatDateTime(job.scheduledFor)}</span>
              <span role="cell">
                <Badge tone={publishJobTone(job.status)}>{calendarJobStatus(job)}</Badge>
              </span>
              <span className="ms-row-actions" role="cell">
                <JobActions
                  actingJobId={actingJobId}
                  job={job}
                  onCancel={onCancel}
                  onPublish={onPublish}
                  onReschedule={onReschedule}
                />
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="ms-list">
      {jobs.map((job) => (
        <article className="ms-list__row ms-calendar-job-row" key={job.id}>
          <div>
            <h3>{job.publishPackage.title}</h3>
            <p>
              {formatDateTime(job.scheduledFor)} · {calendarJobChannel(job)}
            </p>
            {job.failureReason ? <p className="ms-inline-error">{job.failureReason}</p> : null}
          </div>
          <div className="ms-row-actions">
            <Badge tone={publishJobTone(job.status)}>{calendarJobStatus(job)}</Badge>
            <JobActions
              actingJobId={actingJobId}
              job={job}
              onCancel={onCancel}
              onPublish={onPublish}
              onReschedule={onReschedule}
            />
          </div>
        </article>
      ))}
    </div>
  );
}

function calendarJobStatus(job: PublishJobRecord) {
  return job.provider === 'project_release_hold' && job.status === 'scheduled'
    ? t('calendar.status.releaseHold') : publishJobStatusLabel(job.status);
}

function calendarJobChannel(job: PublishJobRecord) {
  if (job.channel?.accountName) return job.channel.accountName;
  if (job.provider !== 'project_release_hold') return job.provider;
  const platform = job.platform === 'youtube' ? 'YouTube' : job.platform === 'tiktok' ? 'TikTok' : job.platform;
  return platform ? `${platform} · ${t('calendar.channel.unassigned')}` : t('calendar.channel.unassigned');
}

function JobActions({
  actingJobId,
  job,
  onCancel,
  onPublish,
  onReschedule
}: {
  actingJobId: string | null;
  job: PublishJobRecord;
  onCancel: (job: PublishJobRecord) => void;
  onPublish: (job: PublishJobRecord) => void;
  onReschedule: (job: PublishJobRecord) => void;
}) {
  const isBusy = actingJobId === job.id;
  if (job.status !== 'scheduled') {
    return null;
  }

  if (job.provider === 'project_release_hold') {
    return <><Link className="cw-asset-control" href={job.publishPackage.projectId
      ? '/publishing?workId='+encodeURIComponent(job.publishPackage.projectId)
      : '/publishing'}>{t('calendar.action.reviewRelease')}</Link>
      <Button disabled={isBusy} onClick={() => void onCancel(job)} size="sm" variant="ghost">
        {t('calendar.action.cancel')}
      </Button></>;
  }

  return (
    <>
      <Button isLoading={isBusy} onClick={() => void onPublish(job)} size="sm" variant="primary">
        {t('calendar.action.publish')}
      </Button>
      <Button disabled={isBusy} onClick={() => onReschedule(job)} size="sm" variant="secondary">
        {t('calendar.action.reschedule')}
      </Button>
      <Button disabled={isBusy} onClick={() => void onCancel(job)} size="sm" variant="ghost">
        {t('calendar.action.cancel')}
      </Button>
    </>
  );
}

type ScheduleFormInput = {
  channelId: string;
  date: string;
  publishPackageId: string;
  time: string;
};

function ScheduleForm({
  channels,
  initialDate,
  initialTime,
  isReschedule,
  onCancel,
  onSubmit,
  packages,
  selectedJob
}: {
  channels: ChannelRecord[];
  initialDate: string;
  initialTime: string;
  isReschedule: boolean;
  onCancel: () => void;
  onSubmit: (input: ScheduleFormInput) => void;
  packages: PublishPackageRecord[];
  selectedJob: PublishJobRecord | null;
}) {
  const [publishPackageId, setPublishPackageId] = useState(selectedJob?.publishPackageId ?? packages[0]?.id ?? '');
  const [channelId, setChannelId] = useState(selectedJob?.channelId ?? '');
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({ channelId, date, publishPackageId, time });
  }

  return (
    <form className="ms-calendar-schedule-form" onSubmit={handleSubmit}>
      <Select
        disabled={isReschedule}
        label={t('calendar.form.package')}
        name="publishPackageId"
        onChange={(event) => setPublishPackageId(event.currentTarget.value)}
        required
        value={publishPackageId}
      >
        {packages.map((publishPackage) => (
          <option key={publishPackage.id} value={publishPackage.id}>
            {publishPackage.title}
          </option>
        ))}
      </Select>
      <Select
        label={t('calendar.form.channel')}
        name="channelId"
        onChange={(event) => setChannelId(event.currentTarget.value)}
        value={channelId}
      >
        <option value="">{t('calendar.form.defaultChannel')}</option>
        {channels.map((channel) => (
          <option key={channel.id} value={channel.id}>
            {channel.accountName} · {channel.platform}
          </option>
        ))}
      </Select>
      <Input
        label={t('calendar.form.date')}
        name="date"
        onChange={(event) => setDate(event.currentTarget.value)}
        required
        type="date"
        value={date}
      />
      <Input
        label={t('calendar.form.time')}
        name="time"
        onChange={(event) => setTime(event.currentTarget.value)}
        required
        type="time"
        value={time}
      />
      <div className="ms-form-actions">
        <Button type="button" onClick={onCancel} variant="secondary">
          {t('common.cancel')}
        </Button>
        <Button disabled={!publishPackageId} type="submit" variant="primary">
          {isReschedule ? t('calendar.action.reschedule') : t('calendar.action.schedule')}
        </Button>
      </div>
    </form>
  );
}

function CalendarStatBubble({ label, tone, value }: { label: string; tone?: string; value: string }) {
  return (
    <div className="ms-calendar-stat-bubble" data-tone={tone}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function summarizeJobs(jobs: PublishJobRecord[]) {
  return jobs.reduce(
    (summary, job) => ({
      ...summary,
      [job.status]: summary[job.status] + 1,
      total: summary.total + 1
    }),
    { cancelled: 0, failed: 0, published: 0, publishing: 0, scheduled: 0, total: 0 }
  );
}

function matchesJobFilters(job: PublishJobRecord, statusFilter: JobFilter, searchQuery: string) {
  if (statusFilter === 'visible' ? job.status === 'cancelled' : statusFilter !== 'all' && job.status !== statusFilter) {
    return false;
  }

  const query = searchQuery.trim().toLocaleLowerCase();
  if (!query) {
    return true;
  }

  const searchable = [
    job.publishPackage.title,
    job.channel?.accountName,
    job.channel?.accountHandle,
    job.provider,
    publishJobStatusLabel(job.status)
  ]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();

  return searchable.includes(query);
}

function getVisibleDays(view: CalendarView, selectedDate: string) {
  if (view === 'day') {
    return [selectedDate];
  }

  if (view === 'week') {
    return rangeDays(getWeekStart(selectedDate), 7);
  }

  const date = new Date(`${selectedDate}T00:00:00`);
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const gridStart = new Date(first);
  gridStart.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  return rangeDays(toDateKey(gridStart), 42);
}

function rangeDays(startDate: string, count: number) {
  const start = new Date(`${startDate}T00:00:00`);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return toDateKey(date);
  });
}

function getWeekStart(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00`);
  const day = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - day);
  return toDateKey(date);
}

function createScheduledFor(date: string, time: string) {
  return new Date(`${date}T${time}:00`).toISOString();
}

function getDefaultScheduleTime() {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return toTimeValue(date);
}

function compareJobsAsc(left: PublishJobRecord, right: PublishJobRecord) {
  return new Date(left.scheduledFor).getTime() - new Date(right.scheduledFor).getTime();
}

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toTimeValue(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(getRuntimeLocale(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function formatDateLabel(dateKey: string) {
  return new Intl.DateTimeFormat(getRuntimeLocale(), {
    year: 'numeric',
    month: 'long',
    day: '2-digit',
    weekday: 'short'
  }).format(new Date(`${dateKey}T00:00:00`));
}

function formatShortDate(dateKey: string) {
  return new Intl.DateTimeFormat(getRuntimeLocale(), {
    month: 'short',
    day: '2-digit'
  }).format(new Date(`${dateKey}T00:00:00`));
}

function formatDayNumber(dateKey: string) {
  return String(new Date(`${dateKey}T00:00:00`).getDate());
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(getRuntimeLocale(), {
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function getWeekdayLabels() {
  const monday = new Date('2024-01-01T00:00:00');
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    return new Intl.DateTimeFormat(getRuntimeLocale(), { weekday: 'short' }).format(date);
  });
}

function calendarViewLabel(view: CalendarView) {
  const keys = {
    day: 'calendar.view.day',
    list: 'calendar.view.list',
    month: 'calendar.view.month',
    week: 'calendar.view.week'
  } as const satisfies Record<CalendarView, MessageKey>;

  return t(keys[view]);
}

function jobFilterLabel(filter: JobFilter) {
  if (filter === 'visible') return t('calendar.filter.excludeCancelled');
  if (filter === 'all') {
    return t('calendar.filter.all');
  }

  return publishJobStatusLabel(filter);
}

function publishJobStatusLabel(status: PublishJobRecord['status']) {
  const keys = {
    cancelled: 'calendar.jobStatus.cancelled',
    failed: 'calendar.jobStatus.failed',
    published: 'calendar.jobStatus.published',
    publishing: 'calendar.jobStatus.publishing',
    scheduled: 'calendar.jobStatus.scheduled'
  } as const satisfies Record<PublishJobRecord['status'], MessageKey>;

  return t(keys[status]);
}

function publishJobTone(status: PublishJobRecord['status']): BadgeTone {
  if (status === 'published') {
    return 'success';
  }

  if (status === 'failed') {
    return 'danger';
  }

  if (status === 'cancelled') {
    return 'neutral';
  }

  return 'warning';
}
