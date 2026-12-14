'use client';

import { ExternalLink, FileText, Layers, Link2, Mic, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Button, Drawer } from '../../ui/primitives';
import {
  describeRevisionRoute,
  formatBriefContentType,
  formatBriefLanguage,
  formatBriefPlatforms,
  formatShortTimestamp
} from './brief-format';
import { CreativeBriefFields } from './creation-context-drawer';
import type { Brief, CreatorContext, Revision } from './creator-api';

type SourceSnapshot = CreatorContext['project']['sourceSnapshots'][number];

export function ProjectBriefDrawer({
  revisions,
  selectedRevisionId,
  headRevisionId,
  confirmedRevisionId,
  sourceSnapshots,
  filesCount,
  narrationVoiceName,
  onSelectRevision,
  onClose,
  onDiscuss,
  onSave,
  onConfirm,
  onHistory
}: {
  revisions: Revision[];
  selectedRevisionId: string;
  headRevisionId: string;
  confirmedRevisionId: string | null;
  sourceSnapshots: SourceSnapshot[];
  filesCount: number;
  narrationVoiceName?: string | null;
  onSelectRevision: (revisionId: string) => void;
  onClose: () => void;
  onDiscuss: () => void;
  onSave: (brief: Brief) => Promise<void>;
  onConfirm: () => Promise<void>;
  onHistory: () => void;
}) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const tr = (cn: string, en: string) => (zh ? cn : en);

  const orderedRevisions = useMemo(
    () => [...revisions].sort((a, b) => b.ordinal - a.ordinal),
    [revisions]
  );
  const activeRevision = useMemo(
    () => orderedRevisions.find((item) => item.id === selectedRevisionId)
      ?? orderedRevisions.find((item) => item.id === headRevisionId)
      ?? orderedRevisions[0],
    [orderedRevisions, selectedRevisionId, headRevisionId]
  );
  const brief = activeRevision.brief;
  const isHead = activeRevision.id === headRevisionId;
  const isCurrentConfirmed = activeRevision.id === confirmedRevisionId && Boolean(activeRevision.confirmedAt);
  const isHistoricalConfirmed = !isCurrentConfirmed && Boolean(activeRevision.confirmedAt);

  const [draft, setDraft] = useState(brief);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const content = useRef<HTMLDivElement>(null);
  const changed = JSON.stringify(draft) !== JSON.stringify(brief);

  useEffect(() => {
    setDraft(brief);
    setEditing(false);
    setError('');
  }, [activeRevision.id, brief]);

  useEffect(() => {
    content.current?.querySelector<HTMLElement>(editing ? 'input' : 'h3')?.focus();
  }, [editing]);

  async function commit(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
      setEditing(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : tr('操作未完成，请重试。', 'The change could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  const strategyFields = [
    [tr('创作目标', 'Objective'), brief.objective],
    [tr('目标受众', 'Audience'), brief.audience],
    [tr('核心观点', 'Core argument'), brief.coreArgument],
    [tr('内容角度', 'Angle'), brief.angle],
    [tr('成功信号', 'Success signal'), brief.successSignal]
  ].filter(([, value]) => Boolean(value?.trim()));

  const details = ([
    [tr('内容结构', 'Outline'), brief.outline],
    [tr('制作约束', 'Constraints'), brief.constraints],
    [tr('生产资源', 'Resources'), brief.resourceNeeds],
    [tr('待确认事项', 'Open questions'), brief.openQuestions]
  ] as const).filter(([, items]) => items?.some((item) => item.trim()));

  const route = describeRevisionRoute(activeRevision, zh);
  const linkedSources = sourceSnapshots.filter((source) => activeRevision.sourceIds.includes(source.id));
  const platforms = formatBriefPlatforms(brief.platforms, zh);
  const confirmedLabel = formatShortTimestamp(activeRevision.confirmedAt, locale);

  return <Drawer isOpen onClose={() => { if (!busy) onClose(); }}
    className="cw-project-source-drawer cw-intake-drawer cw-brief-drawer" title={tr('创作简报', 'Creative brief')}>
    <form className="cw-intake-form" onSubmit={event => {
      event.preventDefault();
      if (editing && changed && draft.topic.trim() && !busy) void commit(() => onSave(draft));
    }}>
      <div className="cw-intake-content cw-brief-drawer-content" ref={content}>
        <div className="cw-brief-drawer-status">
          <div className="cw-brief-drawer-version">
            {orderedRevisions.length > 1 && !editing ? (
              <label className="cw-brief-version-select">
                <span className="ms-sr-only">{tr('切换简报版本', 'Switch brief version')}</span>
                <select
                  value={activeRevision.id}
                  onChange={(event) => onSelectRevision(event.target.value)}
                  disabled={busy}
                >
                  {orderedRevisions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {tr(
                        `版本 ${item.ordinal}${item.id === headRevisionId ? '（当前）' : ''}`,
                        `Version ${item.ordinal}${item.id === headRevisionId ? ' (Current)' : ''}`
                      )}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <strong>{tr(`版本 ${activeRevision.ordinal}`, `Version ${activeRevision.ordinal}`)}</strong>
            )}
            <Badge tone={isCurrentConfirmed ? 'success' : isHistoricalConfirmed ? 'neutral' : 'warning'}>
              {isCurrentConfirmed
                ? tr('当前已确认', 'Confirmed')
                : isHistoricalConfirmed
                  ? tr('历史确认快照', 'Historical snapshot')
                  : tr('待确认草稿', 'Draft')}
            </Badge>
          </div>
          {confirmedLabel && (
            <small className="cw-brief-drawer-time">
              {tr(`${confirmedLabel} 确认`, `Confirmed ${confirmedLabel}`)}
            </small>
          )}
        </div>

        {editing ? <CreativeBriefFields brief={draft} onChange={setDraft} /> : <>
          <section className="cw-brief-hero" aria-label={tr('主题与基础规格', 'Topic and overview')}>
            <h3 tabIndex={-1}>{brief.topic || tr('未命名创作主题', 'Untitled creative topic')}</h3>
            <div className="cw-brief-meta-grid">
              <div className="cw-brief-meta-cell">
                <span>{tr('内容形态', 'Format')}</span>
                <strong>{formatBriefContentType(brief.format, zh)}</strong>
              </div>
              <div className="cw-brief-meta-cell">
                <span>{tr('发布语言', 'Language')}</span>
                <strong>{formatBriefLanguage(brief.language, zh)}</strong>
              </div>
              <div className="cw-brief-meta-cell">
                <span>{tr('目标平台', 'Platforms')}</span>
                <strong>{platforms || tr('未限定', 'Any platform')}</strong>
              </div>
              <div className="cw-brief-meta-cell">
                <span>{tr('素材与配音', 'Assets & voice')}</span>
                <strong>
                  {narrationVoiceName
                    ? tr(`${narrationVoiceName}${filesCount ? ` · ${filesCount} 份文件` : ''}`, `${narrationVoiceName}${filesCount ? ` · ${filesCount} files` : ''}`)
                    : filesCount
                      ? tr(`${filesCount} 份项目文件`, `${filesCount} project files`)
                      : linkedSources.length
                        ? tr(`${linkedSources.length} 个参考来源`, `${linkedSources.length} linked sources`)
                        : tr('纯想法起稿', 'Idea-first start')}
                </strong>
              </div>
            </div>
          </section>

          <section className="cw-brief-section" aria-label={tr('创作定位与策略', 'Creative strategy')}>
            <header className="cw-brief-section__head">
              <FileText size={14} aria-hidden="true" />
              <h4>{tr('创作定位与策略', 'Creative strategy')}</h4>
            </header>
            {strategyFields.length > 0 ? (
              <dl className="cw-brief-dl">
                {strategyFields.map(([label, value]) => (
                  <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                ))}
              </dl>
            ) : (
              <div className="cw-brief-empty-note">
                <p>
                  {tr(
                    '当前为快速起稿模式，目标受众与核心观点由对话及锁定视觉方案承接。如需显式补充文字约束，可随时微调。',
                    'Started in quick-draft mode; audience and angle are carried by the conversation and locked visual direction.'
                  )}
                </p>
                {isHead && (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditing(true)}>
                    {tr('补充创作定位', 'Add strategy details')}
                  </Button>
                )}
              </div>
            )}
          </section>

          {route && (
            <section className="cw-brief-section" aria-label={tr('制作路线与视觉规格', 'Production route and visual spec')}>
              <header className="cw-brief-section__head">
                <Sparkles size={14} aria-hidden="true" />
                <h4>{tr('锁定制作路线与视觉风格', 'Locked production route & style')}</h4>
              </header>
              <dl className="cw-brief-dl">
                <div>
                  <dt>{tr('制作路线', 'Route')}</dt>
                  <dd>{route.routeLabel}</dd>
                </div>
                {route.styleName && (
                  <div>
                    <dt>{tr('视觉风格', 'Visual style')}</dt>
                    <dd>
                      <strong className="cw-brief-style-name">{route.styleName}</strong>
                      {route.styleDescription && <p className="cw-brief-subcopy">{route.styleDescription}</p>}
                    </dd>
                  </div>
                )}
                {(route.themeName || route.themeColors.length > 0 || route.paceLabel) && (
                  <div>
                    <dt>{tr('主题与节奏', 'Theme & pace')}</dt>
                    <dd>
                      <div className="cw-brief-theme-row">
                        {route.themeName && <span>{route.themeName}</span>}
                        {route.themeColors.length > 0 && (
                          <span className="cw-brief-swatches" aria-label={tr('主题色板', 'Theme palette')}>
                            {route.themeColors.map((hex, index) => (
                              <i key={`${hex}-${index}`} style={{ backgroundColor: hex }} title={hex} />
                            ))}
                          </span>
                        )}
                      </div>
                      {route.paceLabel && <small className="cw-brief-pace">{route.paceLabel}</small>}
                    </dd>
                  </div>
                )}
                {route.reason && (
                  <div>
                    <dt>{tr('选用理由', 'Rationale')}</dt>
                    <dd>{route.reason}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          {narrationVoiceName && (
            <section className="cw-brief-section cw-brief-section--compact" aria-label={tr('配音设置', 'Narration voice')}>
              <header className="cw-brief-section__head">
                <Mic size={14} aria-hidden="true" />
                <h4>{tr('项目配音', 'Project narration voice')}</h4>
              </header>
              <p className="cw-brief-inline-value">{narrationVoiceName}</p>
            </section>
          )}

          {linkedSources.length > 0 && (
            <section className="cw-brief-section" aria-label={tr('参考来源', 'Linked sources')}>
              <header className="cw-brief-section__head">
                <Link2 size={14} aria-hidden="true" />
                <h4>{tr(`参考来源 · ${linkedSources.length}`, `Linked sources · ${linkedSources.length}`)}</h4>
              </header>
              <ul className="cw-brief-source-list">
                {linkedSources.map((source) => (
                  <li key={source.id}>
                    <strong>{source.snapshot.title || source.snapshot.url || tr('未命名来源', 'Untitled source')}</strong>
                    {source.snapshot.url && (
                      <a href={source.snapshot.url} target="_blank" rel="noreferrer">
                        <span>{source.snapshot.url.replace(/^https?:\/\//i, '')}</span>
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {details.length > 0 && (
            <section className="cw-brief-section" aria-label={tr('执行细节与约束', 'Execution details')}>
              <header className="cw-brief-section__head">
                <Layers size={14} aria-hidden="true" />
                <h4>{tr('执行细节与约束', 'Execution details')}</h4>
              </header>
              <dl className="cw-brief-dl">
                {details.map(([label, items]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <ul className="cw-brief-bullet-list">
                        {items?.filter((item) => item.trim()).map((item, index) => <li key={index}>{item}</li>)}
                      </ul>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </>}
        {error && <p className="ms-inline-error" role="alert">{error}</p>}
      </div>
      <footer className="cw-intake-footer cw-brief-drawer-footer">
        {editing ? <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setDraft(brief); setError(''); setEditing(false); }}>{tr('取消修改', 'Cancel changes')}</Button>
          <Button size="sm" variant="primary" type="submit" isLoading={busy} disabled={!changed || !draft.topic.trim()}>{tr('保存修改', 'Save changes')}</Button>
        </> : !isHead ? <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSelectRevision(headRevisionId)}>{tr('回到最新版本', 'Back to latest')}</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={onDiscuss}>{tr('和 AI 讨论', 'Discuss with AI')}</Button>
        </> : <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onHistory}>{tr('版本记录', 'Version history')}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(true)}>{tr('补充 / 微调', 'Edit')}</Button>
          <Button size="sm" variant={isCurrentConfirmed ? 'primary' : 'secondary'} disabled={busy} onClick={onDiscuss}>{tr('和 AI 讨论', 'Discuss with AI')}</Button>
          {!isCurrentConfirmed && <Button size="sm" variant="primary" isLoading={busy} onClick={() => void commit(onConfirm)}>{tr('确认简报', 'Confirm brief')}</Button>}
        </>}
      </footer>
    </form>
  </Drawer>;
}
