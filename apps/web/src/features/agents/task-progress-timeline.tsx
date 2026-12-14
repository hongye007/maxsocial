'use client';

import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { t, type MessageKey } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { buildChatProgressTimeline, type ChatProgressItem, type TaskProgressEvent } from './agent-task-progress';

export function TaskProgressTimeline({
  checkedAt,
  completedAt,
  startedAt,
  status,
  timeline,
  heading: customHeading
}: {
  checkedAt?: string;
  completedAt?: string | null;
  startedAt?: string | null;
  status: string;
  timeline: TaskProgressEvent[];
  heading?: string;
}) {
  const items = buildChatProgressTimeline(timeline);
  const isRunning = status === 'pending' || status === 'claimed' || status === 'running' || status === 'cancel_requested';
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isRunning]);

  if (items.length === 0 && !isRunning) {
    return null;
  }

  const effectiveStart = startedAt ?? timeline[0]?.createdAt ?? null;
  const effectiveEnd = isRunning
    ? new Date(nowMs).toISOString()
    : completedAt ?? checkedAt ?? timeline[timeline.length - 1]?.createdAt ?? null;
  const elapsed = formatElapsedTime(effectiveStart, effectiveEnd);
  const elapsedLabel = elapsed ? `${t('agents.progress.elapsed')} ${elapsed}` : null;
  const heading = customHeading ?? (isRunning
    ? t('agents.progress.running')
    : status === 'failed' || status === 'cancelled' || status === 'interrupted'
      ? t('agents.progress.failed')
      : t('agents.progress.completed'));
  const content = items.length > 0 ? <TaskProgressItems items={items} isRunning={isRunning} /> : null;

  if (isRunning) {
    return (
      <section className="ms-agent-progress ms-agent-progress--running" aria-label={heading}>
        <div className="ms-agent-progress__header">
          <span className="ms-agent-progress__live-dot" aria-hidden="true" />
          <strong role="status">{heading}</strong>
          {elapsedLabel ? <small>{elapsedLabel}</small> : null}
        </div>
        {content}
      </section>
    );
  }

  return (
    <details className="ms-agent-progress" open={status === 'failed'}>
      <summary>
        <span>{heading}</span>
        {elapsedLabel ? <small>{elapsedLabel}</small> : null}
      </summary>
      {content}
    </details>
  );
}

function ProgressRowList({ items, isRunning, allowFallbackActive }: { items: ChatProgressItem[]; isRunning: boolean; allowFallbackActive: boolean }) {
  const lastRunningIndex = items.reduce((last, item, idx) => (item.status === 'running' ? idx : last), -1);
  const hasActiveRow = isRunning && lastRunningIndex >= 0;
  return (
    <>
      {items.map((item, index) => {
        const superseded = item.status === 'running' && (
          index < lastRunningIndex || (item.category === 'tool' && index < items.length - 1)
        );
        const effectiveItem = superseded ? { ...item, status: 'completed' as const } : item;
        const pending = effectiveItem.status === 'running' && isRunning;
        const label = formatProgressItemLabel(effectiveItem, isRunning);
        const showDuration = effectiveItem.durationMs !== null && effectiveItem.durationMs >= 500;
        return (
          <div
            className={cn(
              'ms-agent-progress__item',
              `ms-agent-progress__item--${effectiveItem.category}`,
              pending && 'ms-agent-progress__item--active',
              effectiveItem.status === 'failed' && 'ms-agent-progress__item--failed'
            )}
            key={effectiveItem.id}
          >
            {effectiveItem.category === 'commentary' ? (
              <p>{effectiveItem.label}</p>
            ) : (
              <>
                <span className="ms-agent-progress__marker" aria-hidden="true">
                  {pending ? (
                    <LoaderCircle className="ms-agent-progress__spinner" size={12} strokeWidth={2.2} />
                  ) : effectiveItem.status === 'running' ? (
                    '·'
                  ) : effectiveItem.status === 'failed' ? (
                    '!'
                  ) : (
                    '✓'
                  )}
                </span>
                <div>
                  <span>{label}</span>
                  {effectiveItem.detail ? <small>{effectiveItem.detail}</small> : null}
                  {showDuration ? <time>{formatDurationMs(effectiveItem.durationMs!)}</time> : null}
                  {pending ? (() => {
                    const pctMatch = label.match(/(\d{1,3})%/);
                    const pct = pctMatch ? Math.min(100, Math.max(0, Number(pctMatch[1]))) : null;
                    return pct !== null ? (
                      <div className="ms-agent-progress__bar" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </div>
                    ) : null;
                  })() : null}
                </div>
              </>
            )}
          </div>
        );
      })}
      {allowFallbackActive && isRunning && !hasActiveRow ? (
        <div className="ms-agent-progress__item ms-agent-progress__item--plan ms-agent-progress__item--active">
          <span className="ms-agent-progress__marker" aria-hidden="true">
            <LoaderCircle className="ms-agent-progress__spinner" size={12} strokeWidth={2.2} />
          </span>
          <div>
            <span>{t('agents.progress.running')}</span>
          </div>
        </div>
      ) : null}
    </>
  );
}

function TaskProgressItems({ items, isRunning }: { items: ChatProgressItem[]; isRunning: boolean }) {
  const milestones = items.filter((item) => item.category === 'plan');
  const details = items.filter((item) => item.category !== 'plan');
  if (!milestones.length) {
    return (
      <div className="ms-agent-progress__items">
        <ProgressRowList items={items} isRunning={isRunning} allowFallbackActive />
      </div>
    );
  }
  return (
    <div className="ms-agent-progress__items">
      <ProgressRowList items={milestones} isRunning={isRunning} allowFallbackActive />
      {details.length > 0 ? (
        <details className="ms-agent-progress__details">
          <summary>
            {`查看底层执行细节（${details.length} 条）`}
          </summary>
          <div className="ms-agent-progress__details-list">
            <ProgressRowList items={details} isRunning={isRunning} allowFallbackActive={false} />
          </div>
        </details>
      ) : null}
    </div>
  );
}

function formatProgressItemLabel(item: ChatProgressItem, isRunning: boolean) {
  if (item.category === 'plan') {
    return item.label;
  }

  const state = item.status === 'running' ? 'running' : item.status === 'failed' ? 'failed' : 'completed';
  if (state === 'running' && !isRunning) return t('agents.progress.stepStarted');
  switch (item.kind) {
    case 'project_sources':
      return t(`agents.progress.projectSources.${state}` as MessageKey);
    case 'project_analysis':
      return t(`agents.progress.projectAnalysis.${state}` as MessageKey);
    case 'read':
      return t(`agents.progress.read.${state}` as MessageKey);
    case 'search':
      return t(`agents.progress.search.${state}` as MessageKey);
    case 'list':
      return t(`agents.progress.list.${state}` as MessageKey);
    case 'file_change':
      return t(`agents.progress.fileChange.${state}` as MessageKey);
    case 'tool':
      return t(`agents.progress.tool.${state}` as MessageKey);
    case 'web_search':
      return t(`agents.progress.webSearch.${state}` as MessageKey);
    case 'image_view':
      return t(`agents.progress.imageView.${state}` as MessageKey);
    case 'agent':
      return t(`agents.progress.agent.${state}` as MessageKey);
    default:
      return t(`agents.progress.command.${state}` as MessageKey);
  }
}

function formatElapsedTime(start: string | null | undefined, end: string | null | undefined) {
  if (!start || !end) {
    return null;
  }
  const durationMs = new Date(end).getTime() - new Date(start).getTime();
  return Number.isFinite(durationMs) && durationMs >= 0 ? formatDurationMs(durationMs) : null;
}

function formatDurationMs(durationMs: number) {
  if (durationMs > 0 && durationMs < 1000) {
    return '<1s';
  }
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}
