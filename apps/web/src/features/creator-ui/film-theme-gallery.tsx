'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { builtinFilmThemes, resolveSoundMood, soundMoodLabels, type FilmTheme } from '@maxsocial/shared';
import { Badge } from '../../ui/primitives';

type Translate = (cn: string, en: string) => string;

const backdropLabels: Record<string, readonly [string, string]> = {
  grid: ['暖白纸面 + 浅网格与裁切标', 'Warm paper, faint grid, crop marks'],
  spotlight: ['纯黑舞台 + 顶部微光', 'Black stage with soft top light'],
  grain: ['暖纸颗粒质感', 'Warm paper grain'],
  'editorial-lines': ['冷白纸面 + 浅灰细线', 'Crisp off-white paper with light-gray rules'],
  dots: ['纯黑底，无装饰', 'Plain black ground'],
  botanical: ['和纸纤维纹理', 'Washi fibre texture']
};

const motionLabels: Record<string, readonly [string, string]> = {
  crisp: ['干脆利落', 'Crisp'],
  cinematic: ['沉稳缓推', 'Slow and cinematic'],
  editorial: ['舒缓展开', 'Unhurried'],
  punchy: ['短促有力', 'Punchy'],
  gentle: ['轻缓安静', 'Gentle']
};

const layoutLabels: Record<string, readonly [string, string]> = {
  manual: ['界面主图 + 编号引线 + 步骤', 'UI plate, numbered callouts, steps'],
  keynote: ['产品图渐隐入黑 + 单一巨型参数', 'Hero object fading to black, one big figure'],
  feature: ['满版照片 + 宋体标题 + 首字下沉', 'Full-bleed photo, serif headline, drop cap'],
  broadsheet: ['报头 + 图表主图 + 数据带', 'Masthead, chart as hero, data strip'],
  poster: ['出血大数字 + 三行粗体', 'Bleeding numeral, three bold lines'],
  scroll: ['竖排标题 + 静物留白 + 印章', 'Vertical title, still life, seal'],
  zine: ['方格手账 + 暖系插画 + 胶囊对照', 'Grid zine, flat editorial art, paired pills'],
  showcase: ['macOS 展台窗 + 轻数据卡 + 声波字幕', 'macOS browser stage, metric cards, waveform caption']
};

export function filmThemeSearchText(theme: FilmTheme) {
  return [
    theme.id,
    theme.name,
    theme.category ?? '',
    theme.description,
    ...(backdropLabels[theme.backdrop ?? ''] ?? []),
    ...(motionLabels[theme.motion ?? ''] ?? []),
    ...(layoutLabels[theme.layout ?? ''] ?? [])
  ].join(' ');
}

export function FilmThemeCard({
  theme,
  text,
  onOpen
}: {
  theme: FilmTheme;
  text: Translate;
  onOpen: () => void;
}) {
  const poster = `/theme-previews/${theme.id}.jpg`;
  return (
    <article className="cw-template-card cw-film-style-card">
      <button
        type="button"
        className="cw-template-card__cover cw-film-style-card__cover"
        style={{ background: theme.color.ground }}
        onClick={onOpen}
        aria-label={text(`预览「${theme.name}」样式效果`, `Preview ${theme.name} style`)}
      >
        <span className="cw-film-style-card__frame">
          <img src={poster} alt={theme.name} loading="lazy" />
        </span>
        <span className="cw-template-card__ratio">9:16</span>
      </button>
      <div className="cw-template-card__body">
        <div className="cw-template-card__header">
          <button type="button" className="cw-template-card__title" onClick={onOpen}>
            <strong>{theme.name}</strong>
          </button>
          <Badge tone="neutral">{theme.category ?? text('视频样式', 'Video style')}</Badge>
        </div>
        <p className="cw-template-card__purpose">{theme.description}</p>
        <div className="cw-film-style-swatches" aria-label={text('主题配色', 'Theme palette')}>
          {[theme.color.ground, theme.color.paper, theme.color.accent, theme.color.ink].map((hex, index) => (
            <i key={`${hex}-${index}`} style={{ background: hex }} title={hex} />
          ))}
          <span>{text(...(motionLabels[theme.motion ?? 'crisp'] ?? ['利落阻尼弹簧', 'Crisp spring']))}</span>
        </div>
        <div className="cw-template-card__actions">
          <button type="button" className="cw-asset-control" onClick={onOpen}>
            {text('查看大图与配置', 'Preview details')}
          </button>
          <Link className="cw-asset-control cw-asset-control--primary" href="/projects?new=1">
            {text('用此样式创作', 'Create with style')}
          </Link>
        </div>
      </div>
    </article>
  );
}

export function FilmThemePreview({
  themeId,
  text,
  zh,
  onClose
}: {
  themeId: string;
  text: Translate;
  zh: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const theme = builtinFilmThemes.find(item => item.id === themeId);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  if (!theme) return null;
  const mood = resolveSoundMood({ themeId: theme.id, styleName: theme.name });
  const moodCopy = zh ? soundMoodLabels[mood].zh : soundMoodLabels[mood].en;
  const paletteChips: Array<{ label: string; hex: string }> = [
    { label: text('舞台底色', 'Ground'), hex: theme.color.ground },
    { label: text('卡片表面', 'Paper'), hex: theme.color.paper },
    { label: text('强调色', 'Accent'), hex: theme.color.accent },
    { label: text('主文字', 'Ink'), hex: theme.color.ink },
    { label: text('字幕底色', 'Caption'), hex: theme.color.caption }
  ];

  return (
    <dialog
      ref={dialog}
      className="cw-asset-dialog"
      aria-label={theme.name}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="cw-asset-dialog-content">
        <header>
          <div className="cw-template-dialog-heading">
            <h2>{theme.name}</h2>
            <Badge tone="neutral">
              9:16 · {theme.category ?? text('视频样式', 'Video style')} · v{theme.version}
            </Badge>
          </div>
          <button autoFocus type="button" className="cw-asset-control" onClick={() => dialog.current?.close()}>
            {text('关闭', 'Close')}
          </button>
        </header>
        <div className="cw-asset-dialog-body">
          <div className="cw-asset-preview-stage cw-film-style-stage" style={{ background: theme.color.ground }}>
            <img src={`/theme-previews/${theme.id}.jpg`} alt={theme.name} />
          </div>
          <aside className="cw-asset-preview-details">
            <p className="cw-template-detail-lead">{theme.description}</p>
            <div className="cw-template-detail-actions">
              <Link
                className="cw-asset-control cw-asset-control--primary"
                href="/projects?new=1"
                onClick={() => dialog.current?.close()}
              >
                {text('用这套样式开始创作', 'Start a project with this style')}
              </Link>
            </div>
            <section>
              <h3>{text('版式与视觉设定', 'Layout & visual specs')}</h3>
              <dl className="cw-film-style-specs">
                <div>
                  <dt>{text('版式', 'Layout')}</dt>
                  <dd>{text(...(layoutLabels[theme.layout ?? 'manual'] ?? ['标准版式', 'Standard']))}</dd>
                </div>
                <div>
                  <dt>{text('底纹', 'Backdrop')}</dt>
                  <dd>{text(...(backdropLabels[theme.backdrop ?? 'grid'] ?? ['纸面', 'Paper']))}</dd>
                </div>
                <div>
                  <dt>{text('节奏', 'Pacing')}</dt>
                  <dd>{text(...(motionLabels[theme.motion ?? 'crisp'] ?? ['干脆利落', 'Crisp']))}</dd>
                </div>
                <div>
                  <dt>{text('默认配乐', 'Default BGM')}</dt>
                  <dd>{moodCopy}</dd>
                </div>
              </dl>
            </section>
            <section>
              <h3>{text('色板与对比度', 'Palette (WCAG AA verified)')}</h3>
              <div className="cw-film-style-palette-list">
                {paletteChips.map(chip => (
                  <span key={chip.label} className="cw-film-style-chip">
                    <i style={{ background: chip.hex }} />
                    <span>{chip.label}</span>
                  </span>
                ))}
              </div>
            </section>
            <section className="cw-template-requirements">
              <h3>{text('制作时会怎样用', 'How production uses it')}</h3>
              <p>
                {text(
                  '镜头按这套样式的版式组织，字幕、标题和数字都换成对应的形态；素材不够时，会按这套样式的插图方向生成无文字配图。图中文案仅为示例。',
                  'Shots follow this layout and its caption, headline and number treatments. When footage is missing, illustrations are generated in this style. Copy shown is an example.'
                )}
              </p>
            </section>
          </aside>
        </div>
      </div>
    </dialog>
  );
}
