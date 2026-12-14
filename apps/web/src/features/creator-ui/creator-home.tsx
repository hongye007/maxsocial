'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { starterCreationTemplates } from '@maxsocial/shared';
import {
  ArrowUp, ArrowUpRight, Bookmark, ChevronRight,
  Flame, LineChart, PenLine, Send, Sparkles, TrendingUp, UserRound, X, Zap, type LucideIcon
} from 'lucide-react';
import {
  type AgentTaskRecord,
  type ContentProjectRecord,
  type InspirationItemRecord
} from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { platformName } from '../publishing/review-labels';
import { ProjectCover, StageTrack } from './project-cover';
import { TrendDigest } from '../trend-radar/trend-digest';
import {
  nextActionForStage,
  resolveProjectStage
} from './home-attention';

const QUICK_TEMPLATE_SLUGS = [
  'opinion-faceless-tts',
  'opinion-avatar-tts',
  'product-launch-promo',
  'github-trending-weekly',
  'financial-brief-60s'
] as const;

const quickTemplateMeta: Record<string, {
  label: readonly [string, string];
  placeholder: readonly [string, string];
  sample: readonly [string, string];
  tone: 'amber' | 'emerald' | 'indigo' | 'sky' | 'teal';
  Icon: LucideIcon;
}> = {
  'opinion-faceless-tts': {
    label: ['观点快评', 'Opinion'],
    placeholder: [
      '输入一个鲜明观点，例如：为什么 90% 的 AI 工具都在做伪需求？',
      'Share a sharp take, e.g. Why 90% of AI tools solve fake problems…'
    ],
    sample: [
      '为什么 90% 的 AI 工具都在做伪需求？拆解真正留得住用户的 3 个产品特征',
      'Why 90% of AI tools solve fake problems: 3 traits of products users actually keep'
    ],
    tone: 'amber',
    Icon: Flame
  },
  'opinion-avatar-tts': {
    label: ['数字人口播', 'Avatar'],
    placeholder: [
      '输入口播主题或提纲，AI 自动生成脚本并驱动数字人出镜…',
      'Enter a talking-head topic or outline — AI drafts script & avatar delivery…'
    ],
    sample: [
      '普通人用 AI 做内容最容易踩的 3 个坑，以及我实测有效的提效工作流',
      '3 common mistakes creators make with AI—and the workflow that actually works'
    ],
    tone: 'emerald',
    Icon: UserRound
  },
  'product-launch-promo': {
    label: ['产品宣传', 'Promo'],
    placeholder: [
      '粘贴产品官网 / GitHub 链接，或写下产品名与核心卖点…',
      'Paste a product URL or GitHub link, or describe its core value…'
    ],
    sample: [
      '为我们的新功能做一条 45 秒发布宣传视频：突出开箱即用、效率翻倍与真实界面演示',
      'Create a 45s launch promo highlighting zero-setup onboarding, 2x speed, and live UI demo'
    ],
    tone: 'indigo',
    Icon: Sparkles
  },
  'github-trending-weekly': {
    label: ['GitHub 热榜', 'GitHub'],
    placeholder: [
      '输入开源项目名或贴入 GitHub 仓库链接，快速拆解亮点与适用场景…',
      'Enter a repo name or paste a GitHub URL to break down its highlights…'
    ],
    sample: [
      '解读本周 GitHub 最火的开源 AI Agent 项目：它解决了什么痛点、值不值得上手？',
      'Break down this week’s top trending AI Agent repo on GitHub: what problem it solves & whether to adopt it'
    ],
    tone: 'sky',
    Icon: TrendingUp
  },
  'financial-brief-60s': {
    label: ['财经复盘', 'Finance'],
    placeholder: [
      '输入行业事件、财报或市场话题，AI 自动梳理 60 秒快讯与数据卡片…',
      'Enter a market event or earnings topic for a 60s data-backed brief…'
    ],
    sample: [
      '60 秒复盘本周科技股与算力板块波动：核心驱动因素与下周关注点',
      '60s recap of this week’s tech & AI compute moves: key drivers and what to watch next'
    ],
    tone: 'teal',
    Icon: LineChart
  }
};

const taskKindLabels: Record<string, readonly [string, string]> = {
  mock_media_render: ['渲染', 'Render'],
  local_cli_agent: ['创作任务', 'Agent task'],
  voiceover: ['配音', 'Voiceover'],
  render: ['渲染', 'Render'],
  media_pipeline: ['素材处理', 'Media pipeline'],
  prepared_project_check: ['作品检查', 'Project check'],
  project_copilot: ['创作助手', 'Copilot'],
  workspace_assistant: ['工作台助手', 'Assistant'],
  reference_video_extraction: ['参考视频拆解', 'Reference extraction'],
  skill_package: ['技能包处理', 'Skill package']
};

const sourceTypeLabels: Record<InspirationItemRecord['sourceType'], readonly [string, string]> = {
  manual: ['手动记录', 'Manual'],
  url: ['链接', 'Link'],
  note: ['笔记', 'Note']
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

function formatElapsed(iso: string, zh: boolean) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 60_000) return zh ? '刚刚' : 'Just now';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return zh ? `${mins} 分钟` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  return zh ? `${hours} 小时` : `${hours}h`;
}

export function CreatorHome({ workspaceId, projects, inbox, tasks }: {
  workspaceId: string;
  projects: ContentProjectRecord[];
  inbox: InspirationItemRecord[];
  tasks: AgentTaskRecord[];
}) {
  const router = useRouter();
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const label = (cn: string, en: string) => (zh ? cn : en);

  const [prompt, setPrompt] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);

  const activeProjects = useMemo(() => projects.filter(p => p.status !== 'archived'), [projects]);

  // Map active running tasks to their project so "正在制作" merges directly into "继续创作"
  const runningByProject = useMemo(() => {
    const map = new Map<string, AgentTaskRecord>();
    const activeStatuses = new Set(['pending', 'claimed', 'running', 'cancel_requested']);
    for (const task of tasks) {
      if (!activeStatuses.has(task.status) || !task.projectId) continue;
      const existing = map.get(task.projectId);
      if (!existing || task.updatedAt > existing.updatedAt) map.set(task.projectId, task);
    }
    return map;
  }, [tasks]);

  const runningProjectCount = runningByProject.size;
  const reviewingProjectCount = useMemo(
    () => activeProjects.filter(p => p.status === 'reviewing').length,
    [activeProjects]
  );

  // Strictly cap Home "继续创作" to 2 rows max (3 columns × 2 rows = 6 cards).
  const continueProjects = useMemo(() => {
    return [...activeProjects]
      .sort((a, b) => {
        const aRun = runningByProject.has(a.id) ? 1 : 0;
        const bRun = runningByProject.has(b.id) ? 1 : 0;
        if (aRun !== bRun) return bRun - aRun;
        return b.updatedAt.localeCompare(a.updatedAt);
      })
      .slice(0, 6);
  }, [activeProjects, runningByProject]);

  const savedIdeas = useMemo(() => inbox.filter(item => !item.archivedAt).slice(0, 5), [inbox]);
  const readyToPublishCount = activeProjects.filter(p => p.status === 'approved' && p.currentStage !== 'release').length;
  const releasingCount = activeProjects.filter(p => p.currentStage === 'package' || p.currentStage === 'release').length;

  const quickTemplates = useMemo(
    () => QUICK_TEMPLATE_SLUGS
      .map(slug => starterCreationTemplates.find(t => t.slug === slug))
      .filter((t): t is NonNullable<typeof t> => Boolean(t)),
    []
  );
  const activeTemplateObj = selectedTemplate ? quickTemplates.find(t => t.slug === selectedTemplate) : null;

  function submitComposer() {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const params = new URLSearchParams({
      new: '1',
      prompt: trimmed,
      send: '1',
      intent: crypto.randomUUID()
    });
    if (selectedTemplate) params.set('creationTemplate', selectedTemplate);
    router.push(`/projects?${params.toString()}`);
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitComposer();
    }
  }

  const activeTemplateMeta = activeTemplateObj ? quickTemplateMeta[activeTemplateObj.slug] : null;
  const composerPlaceholder = activeTemplateMeta
    ? label(activeTemplateMeta.placeholder[0], activeTemplateMeta.placeholder[1])
    : label('输入想法、观点或贴入链接…', 'Describe an idea, opinion, or paste a link…');

  return (
    <div className="cw-home">
      <section className="cw-home-hero" aria-label={label('开始新创作', 'Start a new project')}>
        <h1 className="cw-home-hero__title">
          {zh ? <>今天想<em>创作</em>什么？</> : <>What will you <em>create</em> today?</>}
        </h1>

        <div className="cw-home-composer-wrap">
          <div className="cw-home-composer">
            <div className="cw-home-composer__body">
              <textarea
                className="cw-home-composer__input"
                rows={1}
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                onKeyDown={onComposerKeyDown}
                placeholder={composerPlaceholder}
              />
            </div>

            <div className="cw-home-composer__foot">
              <div className="cw-home-composer__meta">
                {activeTemplateObj ? (() => {
                  const ActiveIcon = activeTemplateMeta?.Icon ?? Sparkles;
                  return (
                    <>
                      <button
                        type="button"
                        className="cw-home-composer__tag"
                        onClick={() => setSelectedTemplate(null)}
                        title={label('取消模板', 'Clear template')}
                      >
                        <ActiveIcon size={12} aria-hidden="true" />
                        <span>{activeTemplateMeta ? label(activeTemplateMeta.label[0], activeTemplateMeta.label[1]) : activeTemplateObj.name}</span>
                        <X size={12} aria-hidden="true" />
                      </button>
                      {activeTemplateMeta && !prompt.trim() && (
                        <button
                          type="button"
                          className="cw-home-composer__sample-btn"
                          onClick={() => setPrompt(label(activeTemplateMeta.sample[0], activeTemplateMeta.sample[1]))}
                        >
                          {label('填入示例', 'Try example')}
                        </button>
                      )}
                    </>
                  );
                })() : (
                  <Link href="/discovery?new=1" className="cw-home-composer__note-link">
                    <PenLine size={13} aria-hidden="true" />
                    <span>{label('记灵感', 'Save idea')}</span>
                  </Link>
                )}
              </div>
              <div className="cw-home-composer__actions">
                <button
                  type="button"
                  className="cw-home-submit"
                  disabled={!prompt.trim()}
                  onClick={submitComposer}
                  aria-label={label('开始创作（Enter 发送，Shift+Enter 换行）', 'Start creating (Enter to send, Shift+Enter for newline)')}
                  title={label('Enter 发送 · Shift+Enter 换行', 'Enter to send · Shift+Enter for newline')}
                >
                  <ArrowUp size={16} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="cw-home-templates" role="group" aria-label={label('模板快选', 'Quick templates')}>
            {quickTemplates.map(tpl => {
              const active = selectedTemplate === tpl.slug;
              const meta = quickTemplateMeta[tpl.slug];
              const Icon = meta?.Icon ?? Sparkles;
              return (
                <button
                  key={tpl.slug}
                  type="button"
                  className="cw-home-chip"
                  data-tone={meta?.tone}
                  aria-pressed={active}
                  onClick={() => setSelectedTemplate(active ? null : tpl.slug)}
                >
                  <span className="cw-home-chip__mark" aria-hidden="true"><Icon size={13} strokeWidth={2} /></span>
                  <span>{meta ? label(meta.label[0], meta.label[1]) : tpl.name}</span>
                </button>
              );
            })}
            <Link href="/assets?kind=template" className="cw-home-chip cw-home-chip--more">
              <span>{label('更多', 'More')}</span>
              <ChevronRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <div className="cw-home-workspace">
        <div className="cw-home-main">
          <section className="cw-home-panel cw-home-panel--continue" aria-label={label('继续创作', 'Continue creating')}>
            <header>
              <h2>
                {label('继续创作', 'Continue creating')}
                {runningProjectCount > 0 && (
                  <span className="cw-home-running-pill">
                    <Zap size={11} aria-hidden="true" />
                    {label(`${runningProjectCount} 个制作中`, `${runningProjectCount} running`)}
                  </span>
                )}
              </h2>
              <Link href="/projects" className="cw-home-header-link">
                {label(`查看全部 ${activeProjects.length}`, `View all ${activeProjects.length}`)}
                <span aria-hidden="true"> →</span>
              </Link>
            </header>

            {continueProjects.length > 0 ? (
              <div className="cw-home-continue-grid">
                {continueProjects.map((project, index) => {
                  const stageKey = resolveProjectStage(project.currentStage);
                  const runningTask = runningByProject.get(project.id);
                  const runningKind = runningTask ? (taskKindLabels[runningTask.kind] ?? [runningTask.kind, runningTask.kind]) : null;
                  const platforms = [...new Set(project.variants.map(v => v.platform).filter(Boolean))];
                  const platformNames = [...new Set(platforms.map(p => platformName(p, zh)))];
                  return (
                    <Link
                      key={project.id}
                      href={`/projects?projectId=${project.id}`}
                      className="cw-home-card"
                      data-running={runningTask ? 'true' : undefined}
                      style={{ '--cw-home-i': index } as CSSProperties}
                    >
                      <ProjectCover workspaceId={workspaceId} project={project} stage={stageKey} platforms={platformNames} />

                      <div className="cw-home-card__body">
                      <div className="cw-home-card__head">
                        <strong className="cw-home-card__title" title={project.title}>{project.title}</strong>
                        {runningTask ? (
                          <span className="cw-home-card__badge" data-tone="running">
                            <Zap size={11} aria-hidden="true" />
                            {label('制作中', 'Running')}
                          </span>
                        ) : project.status === 'reviewing' ? (
                          <span className="cw-home-card__badge" data-tone="review">
                            {label('待审阅', 'Review')}
                          </span>
                        ) : null}
                      </div>

                      <StageTrack stage={stageKey} running={Boolean(runningTask)} zh={zh} />

                      <p className="cw-home-card__next">
                        {runningTask && runningKind
                          ? label(
                              `正在${runningKind[0]} · ${formatElapsed(runningTask.startedAt ?? runningTask.createdAt, true)}`,
                              `${runningKind[1]} in progress · ${formatElapsed(runningTask.startedAt ?? runningTask.createdAt, false)}`
                            )
                          : `${label('下一步：', 'Next: ')}${nextActionForStage(project.currentStage, zh)}`}
                      </p>

                      <small className="cw-home-card__meta">
                        <time dateTime={project.updatedAt}>{formatRelativeDate(project.updatedAt, locale)}</time>
                        {platforms.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{platformNames.slice(0, 2).join(' / ')}</span>
                          </>
                        )}
                      </small>
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <p className="cw-home-empty">
                {label('还没有作品，在上方输入框写一句话即可开始。', 'No projects yet. Type an idea above to get started.')}
              </p>
            )}
          </section>
        </div>

        <aside className="cw-home-activity">
          <section className="cw-home-panel cw-home-panel--discoveries" aria-label={label('灵感与热点', 'Discoveries & saved ideas')}>
            <header>
              <h2>{label('灵感与热点', 'Ideas & trends')}</h2>
              <Link href="/discovery?view=analysis">{label('热点分析', 'Explore trends')} <span aria-hidden="true">→</span></Link>
            </header>
            <div className="cw-home-list">
              <TrendDigest key={workspaceId} workspaceId={workspaceId} mode="home" />
              {savedIdeas.map(item => (
                <Link className="cw-home-item" href="/discovery" key={item.id}>
                  <span className="cw-home-saved-mark" aria-hidden="true"><Bookmark size={13} strokeWidth={1.65} /></span>
                  <span className="cw-home-item-copy">
                    <strong title={item.title}>{item.title}</strong>
                    <small>
                      {item.platform ? platformName(item.platform, zh) : label(...(sourceTypeLabels[item.sourceType] ?? [item.sourceType, item.sourceType]))}
                      <span aria-hidden="true">·</span>
                      <time dateTime={item.capturedAt}>{formatRelativeDate(item.capturedAt, locale)}</time>
                    </small>
                  </span>
                  <ChevronRight size={14} className="cw-home-chevron" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>

          <Link className="cw-home-publish-link" href="/publishing">
            <Send size={14} aria-hidden="true" />
            <span className="cw-home-publish-link__label">{label('发布与复盘', 'Publishing & analytics')}</span>
            <span className="cw-home-publish-link__stats">
              <span><b>{readyToPublishCount}</b>{label('待发布', 'ready')}</span>
              <span><b>{releasingCount}</b>{label('发布中', 'releasing')}</span>
            </span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </aside>
      </div>
    </div>
  );
}

