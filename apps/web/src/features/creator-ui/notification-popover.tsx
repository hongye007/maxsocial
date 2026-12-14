'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  getAgentTaskDiagnostics,
  getCurrentUser,
  getStoredWorkspaceId,
  listAgentTasks,
  listContentProjects,
  type AgentTaskDiagnosticsRecord,
  type AgentTaskRecord,
  type ContentProjectRecord
} from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Drawer } from '../../ui/primitives';
import { ToolbarIcon } from './desktop-toolbar';
import {
  buildHomeAttention,
  nextActionForStage,
  type AttentionFilter,
  type AttentionItem
} from './home-attention';

const taskKindLabels: Record<string, readonly [string, string]> = {
  mock_media_render: ['渲染', 'Render'],
  local_cli_agent: ['创作任务', 'Agent task'],
  voiceover: ['配音', 'Voiceover'],
  render: ['渲染', 'Render'],
  media_pipeline: ['素材处理', 'Media pipeline'],
  prepared_project_check: ['作品检查', 'Project check'],
  project_copilot: ['创作助手', 'Copilot'],
  motion_transfer: ['人物动作复刻', 'Motion transfer'],
  character_sheet: ['人物三视图', 'Character sheet']
};

function formatRelativeDate(value: string, locale: string) {
  const target = new Date(value);
  if (Number.isNaN(target.getTime())) return value;
  const now = new Date();
  const zh = locale === 'zh-CN';
  const sameDay = target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth() && target.getDate() === now.getDate();
  const timeText = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false }).format(target);
  if (sameDay) return zh ? `今天 ${timeText}` : `Today ${timeText}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (target.getFullYear() === yesterday.getFullYear() && target.getMonth() === yesterday.getMonth() && target.getDate() === yesterday.getDate()) {
    return zh ? `昨天 ${timeText}` : `Yesterday ${timeText}`;
  }
  const sameYear = target.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale, sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' }).format(target);
}

export function NotificationPopover() {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const label = (cn: string, en: string) => (zh ? cn : en);

  const [open, setOpen] = useState(false);
  const [workspaceId, setWorkspaceId] = useState('');
  const [projects, setProjects] = useState<ContentProjectRecord[]>([]);
  const [tasks, setTasks] = useState<AgentTaskRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [attentionFilter, setAttentionFilter] = useState<AttentionFilter>('all');

  const [taskId, setTaskId] = useState<string>();
  const [taskTab, setTaskTab] = useState<'analysis' | 'raw'>('analysis');
  const [diagnostics, setDiagnostics] = useState<AgentTaskDiagnosticsRecord | null>(null);
  const [diagnosticsError, setDiagnosticsError] = useState('');

  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void getCurrentUser()
      .then(user => {
        if (!live) return;
        const ws = user.workspaces.find(w => w.id === getStoredWorkspaceId()) ?? user.workspaces[0];
        if (ws) setWorkspaceId(ws.id);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!workspaceId) return;
    let live = true;
    const load = async () => {
      if (open) setLoading(true);
      try {
        const [proj, tsk] = await Promise.all([
          listContentProjects(workspaceId),
          listAgentTasks(workspaceId)
        ]);
        if (live) {
          setProjects(proj);
          setTasks(tsk);
        }
      } catch {
        // Keep silent in topbar background refresh
      } finally {
        if (live) setLoading(false);
      }
    };
    // Avoid competing with initial page requests: fetch immediately when opened, otherwise defer 2.5s.
    const initialTimer = open ? undefined : setTimeout(() => void load(), 2500);
    if (open) void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => {
      live = false;
      if (initialTimer) clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [workspaceId, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const attention = useMemo(() => buildHomeAttention(projects, tasks), [projects, tasks]);
  const projectById = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);
  const selectedTask = tasks.find(task => task.id === taskId);
  const selectedProject = selectedTask?.projectId ? projectById.get(selectedTask.projectId) ?? null : null;
  const dateTime = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);

  useEffect(() => {
    if (!selectedTask) return;
    let disposed = false;
    setDiagnostics(null);
    setDiagnosticsError('');
    void getAgentTaskDiagnostics(selectedTask.workspaceId, selectedTask.id)
      .then(result => { if (!disposed) setDiagnostics(result); })
      .catch(error => { if (!disposed) setDiagnosticsError(error instanceof Error ? error.message : label('诊断加载失败。', 'Diagnostics could not be loaded.')); });
    return () => { disposed = true; };
  }, [selectedTask?.id, selectedTask?.workspaceId]);

  const filteredAttention = attentionFilter === 'all'
    ? attention.items
    : attention.items.filter(item => item.kind === attentionFilter);

  const attentionTabs: Array<{ key: AttentionFilter; text: readonly [string, string]; count: number }> = [
    { key: 'all', text: ['全部', 'All'], count: attention.counts.all },
    { key: 'review', text: ['审阅', 'Review'], count: attention.counts.review },
    { key: 'publish', text: ['发布', 'Publish'], count: attention.counts.publish },
    { key: 'fix', text: ['修复', 'Fix'], count: attention.counts.fix }
  ];

  function openTask(id: string) {
    setOpen(false);
    setTaskTab('analysis');
    setTaskId(id);
  }

  return (
    <div className="cw-notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className="cw-notif-trigger"
        aria-label={label('消息与待处理', 'Messages & attention')}
        title={label('消息与待处理', 'Messages & attention')}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(v => !v)}
      >
        <ToolbarIcon name="messages" />
        {attention.counts.all > 0 && (
          <span
            className="cw-notif-badge"
            data-tone={attention.counts.fix > 0 ? 'danger' : 'accent'}
            aria-label={label(`${attention.counts.all} 项待处理`, `${attention.counts.all} pending`)}
          >
            {attention.counts.all > 99 ? '99+' : attention.counts.all}
          </span>
        )}
      </button>

      {open && (
        <div className="cw-notif-popover" role="dialog" aria-label={label('消息与待办', 'Notifications')}>
          {attention.counts.all > 0 && (
            <div className="cw-home-sidebar-filter cw-notif-popover__tabs" role="tablist" aria-label={label('筛选', 'Filter')}>
              {attentionTabs.map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={attentionFilter === tab.key}
                  onClick={() => setAttentionFilter(tab.key)}
                >
                  {label(tab.text[0], tab.text[1])}
                  {tab.count > 0 && tab.key !== 'all' && <span>{tab.count}</span>}
                </button>
              ))}
            </div>
          )}

          <div className="cw-notif-popover__body">
            {loading && !projects.length ? (
              <p className="cw-notif-popover__empty">{label('正在加载…', 'Loading…')}</p>
            ) : filteredAttention.length > 0 ? (
              <div className="cw-notif-list">
                {filteredAttention.slice(0, 12).map(item => (
                  <PopoverAttentionRow
                    key={item.id}
                    item={item}
                    locale={locale}
                    zh={zh}
                    onInspectTask={openTask}
                    onNavigate={() => setOpen(false)}
                  />
                ))}
              </div>
            ) : (
              <div className="cw-home-all-clear">
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>
                  {attentionFilter === 'all'
                    ? label('暂无待处理消息', 'All caught up')
                    : label('该分类下暂无消息', 'Nothing here')}
                </span>
              </div>
            )}
          </div>

          <footer className="cw-notif-popover__foot">
            <Link href="/messages" onClick={() => setOpen(false)}>
              {label('查看全部消息', 'All messages')} <span aria-hidden="true">→</span>
            </Link>
          </footer>
        </div>
      )}

      {selectedTask ? (
        <Drawer
          className="cw-home-task-drawer"
          description={`${selectedProject?.title ?? label('未关联作品', 'No linked project')} · ${dateTime.format(new Date(selectedTask.updatedAt))}`}
          isOpen
          onClose={() => setTaskId(undefined)}
          title={`${selectedTask.status === 'interrupted' ? label('任务已中断', 'Task interrupted') : label('任务失败', 'Task failed')} · ${selectedTask.kind}`}
        >
          <div className="cw-home-task-tabs" role="tablist" aria-label={label('错误详情', 'Failure details')}>
            <button aria-selected={taskTab === 'analysis'} onClick={() => setTaskTab('analysis')} role="tab" type="button">{label('AI 分析', 'AI analysis')}</button>
            <button aria-selected={taskTab === 'raw'} onClick={() => setTaskTab('raw')} role="tab" type="button">{label('原始信息', 'Raw details')}</button>
          </div>

          {taskTab === 'analysis' ? (
            <TaskAnalysis
              diagnostics={diagnostics}
              error={diagnosticsError}
              failureReason={selectedTask.failureReason}
              zh={zh}
            />
          ) : (
            <TaskRawDetails task={selectedTask} zh={zh} />
          )}

          <div className="cw-home-task-actions">
            {selectedTask.projectId ? <Link href={`/projects?projectId=${selectedTask.projectId}`}>{label('打开作品', 'Open project')}</Link> : null}
            <Link href="/queue">{label('前往任务队列', 'Open task queue')}</Link>
          </div>
        </Drawer>
      ) : null}
    </div>
  );
}

function PopoverAttentionRow({ item, locale, zh, onInspectTask, onNavigate }: {
  item: AttentionItem;
  locale: string;
  zh: boolean;
  onInspectTask: (id: string) => void;
  onNavigate: () => void;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const title = item.title || t('未关联作品', 'No linked project');

  if (item.kind === 'fix' && item.task) {
    const task = item.task;
    const kindPair = taskKindLabels[task.kind] ?? [task.kind, task.kind];
    const failWord = task.status === 'interrupted' ? t('中断', ' interrupted') : t('失败', ' failed');
    return (
      <button type="button" className="cw-notif-row" onClick={() => onInspectTask(task.id)}>
        <span className="cw-notif-row__copy">
          <strong title={title}>{title}</strong>
          <small>
            {t(kindPair[0], kindPair[1])}{failWord}
            {item.failureCount && item.failureCount > 1 ? ` ×${item.failureCount}` : ''}
            <span aria-hidden="true"> · </span>
            <time dateTime={item.updatedAt}>{formatRelativeDate(item.updatedAt, locale)}</time>
          </small>
        </span>
        <span className="cw-notif-status" data-kind="fix">{t('待修复', 'Failed')}</span>
      </button>
    );
  }

  const href = item.kind === 'publish' && item.projectId
    ? `/publishing?workId=${encodeURIComponent(item.projectId)}`
    : item.projectId
      ? `/projects?projectId=${item.projectId}`
      : '/projects';
  const statusLabel = item.kind === 'publish' ? t('待发布', 'Ready') : t('待审阅', 'Review');
  const detailText = item.kind === 'publish'
    ? t('已通过，可发布', 'Approved to publish')
    : nextActionForStage(item.stage ?? null, zh);

  return (
    <Link href={href} className="cw-notif-row" onClick={onNavigate}>
      <span className="cw-notif-row__copy">
        <strong title={title}>{title}</strong>
        <small>
          <span>{detailText}</span>
          <span aria-hidden="true"> · </span>
          <time dateTime={item.updatedAt}>{formatRelativeDate(item.updatedAt, locale)}</time>
        </small>
      </span>
      <span className="cw-notif-status" data-kind={item.kind}>{statusLabel}</span>
    </Link>
  );
}

function TaskAnalysis({ diagnostics, error, failureReason, zh }: {
  diagnostics: AgentTaskDiagnosticsRecord | null;
  error: string;
  failureReason: string | null;
  zh: boolean;
}) {
  const analysis = analyzeTaskFailure(failureReason, zh);
  const checks = (diagnostics?.checks ?? [])
    .map(check => ({ ...check, message: cleanTaskFailure(check.message) }))
    .filter(check => isConciseDiagnostic(check.message));
  const recommendations = (diagnostics?.recommendations ?? [])
    .map(cleanTaskFailure)
    .filter(isConciseDiagnostic);
  return <div className="cw-home-task-analysis">
    <section className="cw-home-task-conclusion">
      <span aria-hidden="true">!</span>
      <div><small>{zh ? '诊断结论' : 'Diagnosis'}</small><h3>{analysis.title}</h3><p>{analysis.detail}</p></div>
    </section>
    <section>
      <h3>{zh ? '建议处理' : 'Recommended actions'}</h3>
      <ol>{analysis.actions.map(action => <li key={action}>{action}</li>)}</ol>
    </section>
    {!diagnostics && !error ? <p className="cw-home-task-loading">{zh ? '正在读取任务诊断…' : 'Loading task diagnostics…'}</p> : null}
    {error ? <p className="cw-home-task-error">{error}</p> : null}
    {checks.length ? <section>
      <h3>{zh ? '运行检查' : 'Runtime checks'}</h3>
      <ul className="cw-home-task-checks">{checks.map(check => <li data-status={check.status} key={check.id}><span aria-hidden="true" />{check.message}</li>)}</ul>
    </section> : null}
    {recommendations.length ? <section>
      <h3>{zh ? '系统建议' : 'System recommendations'}</h3>
      <ul>{recommendations.map(recommendation => <li key={recommendation}>{recommendation}</li>)}</ul>
    </section> : null}
  </div>;
}

function TaskRawDetails({ task, zh }: { task: AgentTaskRecord; zh: boolean }) {
  return <div className="cw-home-task-raw">
    <dl>
      <div><dt>{zh ? '任务 ID' : 'Task ID'}</dt><dd>{task.id}</dd></div>
      <div><dt>{zh ? '状态' : 'Status'}</dt><dd>{task.status}</dd></div>
      <div><dt>{zh ? '类型' : 'Kind'}</dt><dd>{task.kind}</dd></div>
      <div><dt>{zh ? '失败代码' : 'Failure code'}</dt><dd>{task.failureCode ?? '—'}</dd></div>
    </dl>
    <h3>{zh ? '原始错误' : 'Original error'}</h3>
    <pre>{cleanTaskFailure(task.failureReason) || (zh ? '没有记录原始错误。' : 'No original error was recorded.')}</pre>
  </div>;
}

function analyzeTaskFailure(reason: string | null, zh: boolean) {
  const text = cleanTaskFailure(reason).toLocaleLowerCase();
  const actions: string[] = [];
  let title = zh ? '执行未完成，需要检查任务详情' : 'Execution did not complete';
  let detail = zh ? '系统保留了原始错误和运行诊断，可根据下方建议恢复任务。' : 'The original error and runtime diagnostics are available below.';

  if (/unable to locate image|no such file or directory/.test(text)) {
    title = zh ? '引用的素材文件不存在' : 'A referenced asset file is missing';
    detail = zh ? '任务读取素材时找不到目标文件，后续快照和交付步骤因此无法继续。' : 'The task could not read a referenced asset, so later snapshot and delivery steps could not continue.';
    actions.push(zh ? '检查素材路径是否已移动、重命名或被清理。' : 'Check whether the asset was moved, renamed, or removed.');
  }
  if (/apply_patch verification failed|failed to find expected lines/.test(text)) {
    actions.push(zh ? '重新读取最新工程文件，再基于当前内容生成补丁。' : 'Reload the latest project file before generating a new patch.');
  }
  if (/rejected.+rm -f style|commands are not permitted/.test(text)) {
    actions.push(zh ? '改用新的临时目录，避免清理式命令触发安全策略。' : 'Use a new temporary directory instead of cleanup commands blocked by policy.');
  }
  if (/timed out|timeout/.test(text)) {
    actions.push(zh ? '修复前置错误后从检查点重试，避免再次等待到超时。' : 'Fix the preceding errors, then retry from the checkpoint.');
  }
  if (!actions.length) actions.push(zh ? '查看原始信息和运行检查，确认第一个失败步骤。' : 'Review the raw details and runtime checks to identify the first failed step.');
  return { title, detail, actions };
}

function cleanTaskFailure(reason: string | null) {
  return (reason ?? '')
    .replaceAll(String.fromCharCode(27), '')
    .replace(/\[(?:\d{1,2};?)*[a-z]/gi, '')
    .trim();
}

function isConciseDiagnostic(message: string) {
  return Boolean(message) && message.length <= 240 && !/\d{4}-\d{2}-\d{2}t\d{2}:\d{2}:\d{2}/i.test(message);
}
