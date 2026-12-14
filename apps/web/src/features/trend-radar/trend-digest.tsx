'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark, Check, ChevronRight, ExternalLink, Flame, Radar,
  RefreshCw, SlidersHorizontal, Sparkles, TrendingUp
} from 'lucide-react';
import { apiRequest } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button, Drawer } from '../../ui/primitives';

type Source = 'douyin' | 'github' | 'x' | 'youtube' | 'hn';
type Schedule = {
  enabled: boolean;
  intervalHours: number;
  sources: Source[];
  focusAreas?: string[];
  keywords?: string[];
};
type Finding = {
  source: Source;
  title: string;
  url: string;
  summary: string;
  rank: number;
  signal: number;
  metricLabel?: string;
  matchedAreas?: string[];
};
type TrendAngle = { title: string; format: string; hook: string };
type TrendCluster = {
  id: string;
  topic: string;
  heatLevel: 'explosive' | 'rising' | 'steady';
  heatLabel: string;
  whyNow: string;
  summary: string;
  sources: Source[];
  matchedAreas?: string[];
  angles: TrendAngle[];
  evidence: Array<{ source: Source; title: string; url: string; signal: number }>;
};
type Digest = {
  schedule: Schedule;
  lastRunAt?: string;
  nextRunAt?: string;
  runningSince?: string;
  analyzedAt?: string;
  results?: { source: Source; status: 'available' | 'unavailable'; items: Finding[]; fetchedAt?: string }[];
  trends?: TrendCluster[];
};

const ALL_SOURCES: Array<{ id: Source; zh: string; en: string; descZh: string; descEn: string }> = [
  { id: 'douyin', zh: '抖音热榜', en: 'Douyin', descZh: '中文大众爆款与实时社会热点', descEn: 'Chinese mainstream & viral charts' },
  { id: 'github', zh: 'GitHub', en: 'GitHub', descZh: '全球开源项目与 AI 工具飙升榜', descEn: 'Trending open-source & AI repos' },
  { id: 'x', zh: 'X 爆款', en: 'X', descZh: '海外科技圈一手讨论与爆款帖', descEn: 'High-velocity tech & creator posts' },
  { id: 'hn', zh: 'Hacker News', en: 'Hacker News', descZh: '硅谷极客与大模型前沿风向标', descEn: 'Silicon Valley & AI frontpage' },
  { id: 'youtube', zh: 'YouTube', en: 'YouTube', descZh: '全球热门长短视频与视觉趋势', descEn: 'Global trending videos' }
];

const SOURCE_LABELS: Record<Source, readonly [string, string]> = {
  douyin: ['抖音热榜', 'Douyin'],
  github: ['GitHub', 'GitHub'],
  x: ['X', 'X'],
  youtube: ['YouTube', 'YouTube'],
  hn: ['Hacker News', 'HN']
};

const INTERVAL_PRESETS = [
  { hours: 2, zh: '每 2 小时', en: 'Every 2h' },
  { hours: 6, zh: '每 6 小时', en: 'Every 6h' },
  { hours: 12, zh: '每 12 小时', en: 'Every 12h' },
  { hours: 24, zh: '每天一次', en: 'Daily' }
] as const;

const FOCUS_PRESETS = [
  'AI 与大模型',
  '科技与开源',
  '商业与效率',
  '独立开发与出海',
  '热点与社会观点',
  '影视与设计美学'
] as const;

export function TrendDigest({ workspaceId, mode, savedUrls, onSaved }: {
  workspaceId: string;
  mode: 'home' | 'analysis' | 'schedule';
  savedUrls?: ReadonlySet<string>;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const text = (cn: string, en: string) => (zh ? cn : en);
  const sourceLabel = (s: Source) => (zh ? SOURCE_LABELS[s][0] : SOURCE_LABELS[s][1]);

  const [digest, setDigest] = useState<Digest>();
  const [draft, setDraft] = useState<Schedule>();
  const [keywordsInput, setKeywordsInput] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [subTab, setSubTab] = useState<'trends' | 'signals'>('trends');
  const [sourceFilter, setSourceFilter] = useState<Source | 'all'>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<string[]>([]);

  const path = '/workspaces/' + workspaceId + '/trend-digest';

  useEffect(() => {
    let active = true;
    const refresh = () =>
      void apiRequest<Digest>(path)
        .then(value => {
          if (!active) return;
          setDigest(value);
          setDraft(current => current ?? value.schedule);
          setKeywordsInput(current => current || (value.schedule.keywords ?? []).join(', '));
        })
        .catch(() => {
          if (active) setError(zh ? '无法读取热点雷达。' : 'Could not load trend radar.');
        });
    refresh();
    const timer = setInterval(refresh, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [path, zh]);

  async function saveConfig(andRun = false) {
    if (!draft || !draft.sources.length) return;
    setBusy(andRun ? 'save-run' : 'configure');
    setError('');
    try {
      const keywords = keywordsInput
        .split(/[,，、\n]+/)
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      const payload: Schedule = { ...draft, keywords };
      const updated = await apiRequest<Digest>(path, { method: 'PATCH', body: payload, timeoutMs: 30_000 });
      setDigest(updated);
      setDraft(updated.schedule);
      setConfigOpen(false);
      if (andRun) {
        const ran = await apiRequest<Digest>(path + '/run', { method: 'POST', timeoutMs: 90_000 });
        setDigest(ran);
        setDraft(ran.schedule);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text('操作失败。', 'Action failed.'));
    } finally {
      setBusy('');
    }
  }

  async function runScanNow() {
    setBusy('run');
    setError('');
    try {
      const value = await apiRequest<Digest>(path + '/run', { method: 'POST', timeoutMs: 90_000 });
      setDigest(value);
      setDraft(value.schedule);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text('扫描失败，请稍后重试。', 'Scan failed.'));
    } finally {
      setBusy('');
    }
  }

  async function saveToInspiration(payload: { url: string; title: string; summary: string; source: Source }) {
    setBusy('save:' + payload.url);
    setError('');
    try {
      await apiRequest(path + '/save', { method: 'POST', body: payload });
      setSaved(current => [...current, payload.url]);
      onSaved?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text('收藏失败。', 'Save failed.'));
    } finally {
      setBusy('');
    }
  }

  function startCreationFromAngle(topic: string, angle?: TrendAngle) {
    const promptText = angle
      ? `热点话题：${topic}\n创作方向（${angle.format}）：${angle.title}\n开场钩子：${angle.hook}`
      : `围绕当前热点「${topic}」创作一条有观点、有节奏的短视频`;
    const params = new URLSearchParams({
      new: '1',
      prompt: promptText,
      send: '1',
      intent: crypto.randomUUID()
    });
    router.push(`/projects?${params.toString()}`);
  }

  const formatTime = (value?: string) =>
    value ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '—';

  const findings = useMemo(() => digest?.results?.flatMap(r => r.items) ?? [], [digest]);
  const trends = digest?.trends ?? [];
  const activeFocus = digest?.schedule.focusAreas ?? [];
  const filterableAreas = useMemo(() => {
    const fromConfig = [...activeFocus, ...(digest?.schedule.keywords ?? [])];
    const fromData = [...trends.flatMap(t => t.matchedAreas ?? []), ...findings.flatMap(f => f.matchedAreas ?? [])];
    return [...new Set([...fromConfig, ...fromData])].filter(Boolean);
  }, [activeFocus, digest?.schedule.keywords, trends, findings]);

  const filteredTrends = useMemo(
    () => (areaFilter === 'all' ? trends : trends.filter(t => (t.matchedAreas ?? []).includes(areaFilter))),
    [trends, areaFilter]
  );
  const filteredFindings = useMemo(
    () => findings.filter(f => {
      if (sourceFilter !== 'all' && f.source !== sourceFilter) return false;
      if (areaFilter !== 'all' && !(f.matchedAreas ?? []).includes(areaFilter)) return false;
      return true;
    }),
    [findings, sourceFilter, areaFilter]
  );
  const running = Boolean(digest?.runningSince && Date.now() - Date.parse(digest.runningSince) < 300_000) || busy === 'run' || busy === 'save-run';

  // 1. Compact Home rail mode
  if (mode === 'home') {
    const homeItems = trends.length > 0
      ? trends.slice(0, 3).map(tr => ({
          key: tr.id,
          title: tr.topic,
          meta: `${tr.heatLabel} · ${tr.sources.map(sourceLabel).join(' / ')}`,
          href: '/discovery?view=scheduled'
        }))
      : findings.slice(0, 3).map(item => ({
          key: item.url,
          title: item.title,
          meta: `${sourceLabel(item.source)} · #${item.rank}`,
          href: '/discovery?view=scheduled'
        }));

    return (
      <>
        {homeItems.map(item => (
          <Link className="cw-home-item" key={item.key} href={item.href}>
            <span className="cw-home-saved-mark" aria-hidden="true"><TrendingUp size={14} /></span>
            <span className="cw-home-item-copy"><strong>{item.title}</strong><small>{item.meta}</small></span>
            <ChevronRight size={14} className="cw-home-chevron" aria-hidden="true" />
          </Link>
        ))}
        {!homeItems.length && (
          digest && !error ? (
            <Link className="cw-home-item cw-home-digest-setup" href="/discovery?view=scheduled">
              <span className="cw-home-saved-mark" aria-hidden="true"><Radar size={14} /></span>
              <span className="cw-home-item-copy">
                <strong>{text('开启热点雷达', 'Turn on Trend Radar')}</strong>
                <small>{text('定时扫描全网爆款热点与创作方向', 'Scan platform trends & creative angles')}</small>
              </span>
              <ChevronRight size={14} className="cw-home-chevron" aria-hidden="true" />
            </Link>
          ) : (
            <p className="cw-home-empty">
              {error ? text('暂时无法读取热点。', 'Trends temporarily unavailable.') : text('正在读取热点…', 'Loading trends…')}
            </p>
          )
        )}
      </>
    );
  }

  // 2. Full Trend Radar view (used for `schedule` tab — now titled "热点雷达" — and `analysis`)
  const activeSources = digest?.schedule.sources ?? ['douyin', 'github', 'x', 'hn'];

  return (
    <section className="cw-radar">
      {/* Top command bar */}
      <header className="cw-radar-bar">
        <div className="cw-radar-bar__info">
          <div className="cw-radar-bar__title-row">
            <span className="cw-radar-dot" data-live={digest?.schedule.enabled || undefined} aria-hidden="true" />
            <h2>{text('热点雷达', 'Trend Radar')}</h2>
            <span className="cw-radar-pill" data-active={digest?.schedule.enabled || undefined}>
              {digest?.schedule.enabled
                ? text(`每 ${digest.schedule.intervalHours} 小时自动扫描`, `Every ${digest.schedule.intervalHours}h`)
                : text('手动扫描模式', 'Manual mode')}
            </span>
          </div>
          <p className="cw-radar-bar__meta">
            <span>{text('已监测', 'Sources')}：{activeSources.map(sourceLabel).join(' · ')}</span>
            {activeFocus.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{text('焦点', 'Focus')}：{activeFocus.slice(0, 3).join(' / ')}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{text('上次扫描', 'Last scan')}：{formatTime(digest?.lastRunAt)}</span>
          </p>
        </div>

        <div className="cw-radar-bar__actions">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              if (digest) {
                setDraft(digest.schedule);
                setKeywordsInput((digest.schedule.keywords ?? []).join(', '));
              }
              setConfigOpen(true);
            }}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{text('雷达配置', 'Configure')}</span>
          </Button>
          <Button type="button" variant="primary" disabled={running} onClick={() => void runScanNow()}>
            <RefreshCw size={14} className={running ? 'cw-spin' : undefined} aria-hidden="true" />
            <span>{running ? text('正在全网扫描分析…', 'Scanning & analyzing…') : text('立即扫描', 'Scan now')}</span>
          </Button>
        </div>
      </header>

      {error && <p className="ms-inline-error" role="alert">{error}</p>}

      {/* Sub-navigation between AI Trend Clusters and Raw Platform Signals */}
      {(trends.length > 0 || findings.length > 0) && (
        <div className="cw-radar-subbar">
          <div className="cw-radar-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={subTab === 'trends'} onClick={() => setSubTab('trends')}>
              <Flame size={13} aria-hidden="true" />
              <span>{text('趋势研判与创作方向', 'Trend Insights')}</span>
              {trends.length > 0 && <em>{trends.length}</em>}
            </button>
            <button type="button" role="tab" aria-selected={subTab === 'signals'} onClick={() => setSubTab('signals')}>
              <TrendingUp size={13} aria-hidden="true" />
              <span>{text('原始热榜信号', 'Raw Signals')}</span>
              {findings.length > 0 && <em>{findings.length}</em>}
            </button>
          </div>

          <div className="cw-radar-filters">
            {filterableAreas.length > 0 && (
              <>
                <button type="button" aria-pressed={areaFilter === 'all'} onClick={() => setAreaFilter('all')}>
                  {text('全部关注领域', 'All focus')}
                </button>
                {filterableAreas.map(area => (
                  <button key={area} type="button" aria-pressed={areaFilter === area} onClick={() => setAreaFilter(area)}>
                    {area}
                  </button>
                ))}
              </>
            )}
            {subTab === 'signals' && (
              <>
                <button type="button" aria-pressed={sourceFilter === 'all'} onClick={() => setSourceFilter('all')}>
                  {text('全部平台', 'All sources')}
                </button>
                {activeSources.map(s => (
                  <button key={s} type="button" aria-pressed={sourceFilter === s} onClick={() => setSourceFilter(s)}>
                    {sourceLabel(s)}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {/* Empty state before first scan */}
      {!running && !trends.length && !findings.length && (
        <div className="cw-radar-empty">
          <div className="cw-radar-empty__icon" aria-hidden="true"><Radar size={28} /></div>
          <h3>{text('一键扫描全网爆款热点，自动提炼可拍选题', 'Scan platform charts & extract actionable creative directions')}</h3>
          <p>
            {text(
              '热点雷达会定时抓取抖音热榜、GitHub、X、Hacker News 与 YouTube 的实时榜单，聚合跨平台爆发话题，并直接给出你的切入角度和开场钩子。',
              'Trend Radar scans Douyin, GitHub, X, Hacker News, and YouTube on a schedule, clusters emerging topics, and proposes ready-to-shoot angles.'
            )}
          </p>
          <div className="cw-radar-empty__actions">
            <Button type="button" variant="primary" onClick={() => void runScanNow()}>
              <Sparkles size={14} aria-hidden="true" />
              <span>{text('立即扫描一次', 'Run first scan')}</span>
            </Button>
            <Button type="button" variant="secondary" onClick={() => setConfigOpen(true)}>
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>{text('先配置平台与周期', 'Configure radar')}</span>
            </Button>
          </div>
        </div>
      )}

      {/* AI Trend Clusters Grid */}
      {subTab === 'trends' && trends.length > 0 && (
        filteredTrends.length > 0 ? (
        <div className="cw-radar-grid">
          {filteredTrends.map(trend => {
            const firstEvidence = trend.evidence[0];
            const isSaved = firstEvidence ? (saved.includes(firstEvidence.url) || Boolean(savedUrls?.has(firstEvidence.url))) : false;
            return (
              <article key={trend.id} className="cw-radar-card">
                <div className="cw-radar-card__head">
                  <span className="cw-radar-heat" data-level={trend.heatLevel}>
                    <Flame size={12} aria-hidden="true" />
                    {trend.heatLabel}
                  </span>
                  <div className="cw-radar-badges">
                    {(trend.matchedAreas ?? []).map(area => (
                      <span key={area} className="cw-radar-area-tag">{area}</span>
                    ))}
                    {trend.sources.map(s => (
                      <span key={s} className="cw-radar-source-tag">{sourceLabel(s)}</span>
                    ))}
                  </div>
                </div>

                <h3 className="cw-radar-card__title">{trend.topic}</h3>
                <p className="cw-radar-card__why">
                  <strong>{text('爆点研判：', 'Why now: ')}</strong>
                  {trend.whyNow}
                </p>
                {trend.summary && <p className="cw-radar-card__summary">{trend.summary}</p>}

                {trend.angles.length > 0 && (
                  <div className="cw-radar-angles">
                    <div className="cw-radar-angles__label">
                      <Sparkles size={12} aria-hidden="true" />
                      <span>{text('建议创作方向', 'Creative directions')}</span>
                    </div>
                    {trend.angles.map((angle, i) => (
                      <div key={i} className="cw-radar-angle">
                        <div className="cw-radar-angle__copy">
                          <div className="cw-radar-angle__top">
                            <span className="cw-radar-angle__fmt">{angle.format}</span>
                            <strong>{angle.title}</strong>
                          </div>
                          <small>{text('开场钩子：', 'Hook: ')}{angle.hook}</small>
                        </div>
                        <button
                          type="button"
                          className="cw-radar-angle__go"
                          onClick={() => startCreationFromAngle(trend.topic, angle)}
                        >
                          {text('去创作', 'Create')} →
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <footer className="cw-radar-card__foot">
                  <div className="cw-radar-evidence">
                    {trend.evidence.slice(0, 2).map((ev, idx) => (
                      <a key={idx} href={ev.url} target="_blank" rel="noreferrer" title={ev.title}>
                        <span>{sourceLabel(ev.source)}</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                  {firstEvidence && (
                    <button
                      type="button"
                      className="cw-radar-save-btn"
                      disabled={isSaved || busy === 'save:' + firstEvidence.url}
                      onClick={() =>
                        void saveToInspiration({
                          url: firstEvidence.url,
                          title: trend.topic,
                          summary: `${trend.whyNow} ${trend.summary}`,
                          source: firstEvidence.source
                        })
                      }
                    >
                      {isSaved ? <Check size={12} aria-hidden="true" /> : <Bookmark size={12} aria-hidden="true" />}
                      <span>{isSaved ? text('已存灵感', 'Saved') : text('存入灵感', 'Save idea')}</span>
                    </button>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
        ) : (
          <p className="cw-home-empty">{text('当前筛选领域暂无命中趋势，可切换“全部关注领域”或点击「立即扫描」刷新。', 'No trends match this focus filter.')}</p>
        )
      )}

      {/* Raw Platform Signals List */}
      {subTab === 'signals' && filteredFindings.length > 0 && (
        <div className="cw-radar-signals">
          {filteredFindings.map(item => {
            const isSaved = saved.includes(item.url) || Boolean(savedUrls?.has(item.url));
            return (
              <div key={item.source + ':' + item.url} className="cw-radar-signal-row">
                <div className="cw-radar-signal-row__meta">
                  <span className="cw-radar-source-tag">{sourceLabel(item.source)}</span>
                  <span className="cw-radar-rank">#{item.rank}</span>
                </div>
                <div className="cw-radar-signal-row__copy">
                  <a href={item.url} target="_blank" rel="noreferrer">{item.title}</a>
                  {item.summary && <p>{item.summary}</p>}
                </div>
                <div className="cw-radar-signal-row__actions">
                  {item.signal > 0 && (
                    <span className="cw-radar-metric">
                      {item.signal.toLocaleString(locale)} {item.metricLabel ?? ''}
                    </span>
                  )}
                  <button
                    type="button"
                    className="cw-radar-save-btn"
                    disabled={isSaved || busy === 'save:' + item.url}
                    onClick={() => void saveToInspiration(item)}
                  >
                    {isSaved ? text('已收藏', 'Saved') : text('存灵感', 'Save')}
                  </button>
                  <button
                    type="button"
                    className="cw-radar-angle__go"
                    onClick={() => startCreationFromAngle(item.title)}
                  >
                    {text('去创作', 'Create')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Configuration Drawer / Modal */}
      <Drawer
        isOpen={configOpen}
        onClose={() => setConfigOpen(false)}
        title={text('热点雷达配置', 'Trend Radar Settings')}
        description={text('配置自动扫描周期、监测平台和你的关注领域，雷达会定时为你聚合全网爆款。', 'Choose scan frequency, platforms, and focus domains.')}
      >
        {draft && (
          <div className="cw-radar-config">
            <div className="cw-radar-config__block">
              <div className="cw-radar-config__switch-row">
                <div>
                  <strong>{text('开启定时自动扫描', 'Scheduled auto-scan')}</strong>
                  <small>{text('开启后按设定周期在后台自动抓取并更新趋势研判', 'Automatically collect and analyze trends on schedule')}</small>
                </div>
                <label className="cw-switch">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={e => setDraft({ ...draft, enabled: e.target.checked })}
                  />
                  <span className="cw-switch__track" />
                </label>
              </div>
            </div>

            <div className="cw-radar-config__block">
              <label className="cw-radar-config__label">{text('扫描频率', 'Scan interval')}</label>
              <div className="cw-radar-chips">
                {INTERVAL_PRESETS.map(p => (
                  <button
                    key={p.hours}
                    type="button"
                    className="cw-radar-chip"
                    aria-pressed={draft.intervalHours === p.hours}
                    onClick={() => setDraft({ ...draft, intervalHours: p.hours })}
                  >
                    {zh ? p.zh : p.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="cw-radar-config__block">
              <label className="cw-radar-config__label">{text('监测平台（至少选 1 个）', 'Monitored platforms')}</label>
              <div className="cw-radar-source-grid">
                {ALL_SOURCES.map(src => {
                  const checked = draft.sources.includes(src.id);
                  return (
                    <button
                      key={src.id}
                      type="button"
                      className="cw-radar-source-card"
                      aria-pressed={checked}
                      onClick={() => {
                        const next = checked
                          ? draft.sources.filter(v => v !== src.id)
                          : [...draft.sources, src.id];
                        if (next.length) setDraft({ ...draft, sources: next });
                      }}
                    >
                      <div className="cw-radar-source-card__top">
                        <strong>{zh ? src.zh : src.en}</strong>
                        {checked && <Check size={14} aria-hidden="true" />}
                      </div>
                      <small>{zh ? src.descZh : src.descEn}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="cw-radar-config__block">
              <label className="cw-radar-config__label">{text('关注领域（引导 AI 优先提炼这些方向的爆款）', 'Focus domains')}</label>
              <div className="cw-radar-chips">
                {FOCUS_PRESETS.map(area => {
                  const list = draft.focusAreas ?? [];
                  const active = list.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      className="cw-radar-chip"
                      aria-pressed={active}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          focusAreas: active ? list.filter(v => v !== area) : [...list, area]
                        })
                      }
                    >
                      {area}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="cw-radar-config__block">
              <label className="cw-radar-config__label" htmlFor="radar-keywords">
                {text('额外关注关键词（可选，逗号分隔）', 'Extra keywords (optional, comma-separated)')}
              </label>
              <input
                id="radar-keywords"
                className="ms-input"
                type="text"
                value={keywordsInput}
                onChange={e => setKeywordsInput(e.target.value)}
                placeholder={text('例如：GPT, Claude, 独立开发, 出海, 具身智能', 'e.g. GPT, Claude, indie hacking, robotics')}
              />
            </div>

            <div className="cw-radar-config__foot">
              <Button
                type="button"
                variant="secondary"
                disabled={Boolean(busy) || !draft.sources.length}
                onClick={() => void saveConfig(false)}
              >
                {busy === 'configure' ? text('保存中…', 'Saving…') : text('保存配置', 'Save')}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={Boolean(busy) || !draft.sources.length}
                onClick={() => void saveConfig(true)}
              >
                {busy === 'save-run' ? text('扫描中…', 'Scanning…') : text('保存并立即扫描', 'Save & scan now')}
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </section>
  );
}
