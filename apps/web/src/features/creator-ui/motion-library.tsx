import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import {
  motionAssets,
  motionCategories,
  motionEnergyTags,
  motionMediumTags,
  motionRoleTags,
  type MotionAsset
} from '@maxsocial/shared';
import { assetMatches } from './asset-filters';

const energyLabelMap = new Map<string, readonly [string, string]>(
  motionEnergyTags.map(([id, zh, en]) => [id, [zh, en]])
);
const mediumLabelMap = new Map<string, readonly [string, string]>(
  motionMediumTags.map(([id, zh, en]) => [id, [zh, en]])
);
const roleLabelMap = new Map<string, readonly [string, string]>(
  motionRoleTags.map(([id, zh, en]) => [id, [zh, en]])
);
const categoryLabelMap = new Map<string, readonly [string, string]>(
  motionCategories.map(([id, zh, en]) => [id, [zh, en]])
);

export function MotionLibrary({
  zh,
  query = '',
  category = 'all',
  medium = 'all',
  energy = 'all',
  role = 'all'
}: {
  zh: boolean;
  query?: string;
  category?: string;
  medium?: string;
  energy?: string;
  role?: string;
}) {
  const locale = zh ? 0 : 1;
  const [selected, setSelected] = useState<MotionAsset | null>(null);

  const shown = motionAssets.filter((asset) => {
    if (category !== 'all' && asset.category !== category) return false;
    if (medium !== 'all' && !asset.tags.medium.includes(medium as never)) return false;
    if (energy !== 'all' && asset.tags.energy !== energy) return false;
    if (role !== 'all' && !asset.tags.role.includes(role as never)) return false;
    const tagText = [
      ...(categoryLabelMap.get(asset.category) ?? []),
      ...(energyLabelMap.get(asset.tags.energy) ?? []),
      ...asset.tags.medium.flatMap((tag) => mediumLabelMap.get(tag) ?? []),
      ...asset.tags.role.flatMap((tag) => roleLabelMap.get(tag) ?? [])
    ];
    return assetMatches(
      'builtin',
      [asset.id, ...asset.name, ...asset.purpose, ...asset.objects, ...tagText].join(' '),
      'all',
      query
    );
  });

  const grouped = motionCategories
    .map(([id, cn, en]) => ({ id, zh: cn, en, items: shown.filter((asset) => asset.category === id) }))
    .filter((group) => group.items.length > 0);

  if (shown.length === 0) {
    return (
      <p className="cw-empty">
        {zh ? '没有匹配的动效，试试其他关键词或重置筛选。' : 'No matching motions. Try another keyword or reset filters.'}
      </p>
    );
  }

  return (
    <section className="cw-motion-guide" aria-label={zh ? '动效库' : 'Motion library'}>
      {grouped.map((group) => (
        <div key={group.id} className="cw-motion-group">
          <header className="cw-motion-group__header">
            <h2>{zh ? group.zh : group.en}</h2>
            <span>{group.items.length}</span>
          </header>
          <div className="cw-motion-guide-grid">
            {group.items.map((asset) => {
              const energyLabel = energyLabelMap.get(asset.tags.energy)?.[locale];
              const mediumLabel = mediumLabelMap.get(asset.tags.medium[0] ?? '')?.[locale];
              const roleLabel = roleLabelMap.get(asset.tags.role[0] ?? '')?.[locale];
              return (
                <button
                  key={asset.id}
                  type="button"
                  className="cw-motion-tile"
                  onClick={() => setSelected(asset)}
                  aria-label={zh ? `播放动效样片：${asset.name[0]}` : `Play motion sample: ${asset.name[1]}`}
                >
                  <span className="cw-motion-tile__thumb">
                    <img loading="lazy" src={asset.sample.replace(/\.mp4$/u, '.jpg')} alt="" />
                    <span className="cw-motion-tile__play" aria-hidden="true">
                      <Play size={14} />
                    </span>
                  </span>
                  <span className="cw-motion-tile__copy">
                    <strong>{asset.name[locale]}</strong>
                    <span>{asset.purpose[locale]}</span>
                    <span className="cw-motion-tile__tags" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4, fontSize: 11, opacity: 0.78 }}>
                      {mediumLabel && <span>{mediumLabel}</span>}
                      {energyLabel && <span>· {energyLabel}</span>}
                      {roleLabel && <span>· {roleLabel}</span>}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {selected && <MotionPreviewDialog key={selected.id} asset={selected} zh={zh} onClose={() => setSelected(null)} />}
    </section>
  );
}

function MotionPreviewDialog({ asset, zh, onClose }: { asset: MotionAsset; zh: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const locale = zh ? 0 : 1;

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  const catLabel = categoryLabelMap.get(asset.category)?.[locale] ?? asset.category;
  const energyLabel = energyLabelMap.get(asset.tags.energy)?.[locale] ?? asset.tags.energy;
  const mediumLabels = asset.tags.medium.map((tag) => mediumLabelMap.get(tag)?.[locale] ?? tag).join(' / ');
  const roleLabels = asset.tags.role.map((tag) => roleLabelMap.get(tag)?.[locale] ?? tag).join(' / ');

  return (
    <dialog
      ref={dialog}
      className="cw-asset-dialog"
      aria-label={asset.name[locale]}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="cw-asset-dialog-content">
        <header>
          <div className="cw-template-dialog-heading">
            <h2>{asset.name[locale]}</h2>
            <code>
              {asset.id}@{asset.version}
            </code>
          </div>
          <button autoFocus type="button" className="cw-asset-control" onClick={() => dialog.current?.close()}>
            {zh ? '关闭' : 'Close'}
          </button>
        </header>
        <div className="cw-asset-dialog-body">
          <div className="cw-asset-preview-stage">
            <video
              controls
              autoPlay
              loop
              playsInline
              poster={asset.sample.replace(/\.mp4$/u, '.jpg')}
              src={asset.sample}
              aria-label={asset.name[locale] + (zh ? ' · 样片预览' : ' · sample preview')}
            />
          </div>
          <aside className="cw-asset-preview-details">
            <p className="cw-template-detail-lead">{asset.purpose[locale]}</p>
            <section>
              <h3>{zh ? '分类与标签' : 'Category & tags'}</h3>
              <p>{zh ? `分类：${catLabel} · 节奏：${energyLabel}` : `Category: ${catLabel} · Energy: ${energyLabel}`}</p>
              <p>{zh ? `载体：${mediumLabels} · 角色：${roleLabels}` : `Medium: ${mediumLabels} · Role: ${roleLabels}`}</p>
            </section>
            <section>
              <h3>{zh ? '适用对象' : 'Targets'}</h3>
              <p>{asset.objects[locale]}</p>
            </section>
            <section>
              <h3>{zh ? '触发与停留规则' : 'Trigger and reading rules'}</h3>
              <p>{asset.trigger[locale]}</p>
              <p>{asset.reading[locale]}</p>
            </section>
            <section>
              <h3>{zh ? '时间参考' : 'Timing guidance'}</h3>
              <p>
                {zh
                  ? `进场参考 ${asset.enterSeconds} 秒；简单信息参考留读 ${asset.minimumReadSeconds} 秒。实际时长按配音、操作和阅读量自动调整。`
                  : `Entry guide ${asset.enterSeconds}s; simple reading guide ${asset.minimumReadSeconds}s. Actual timing follows voice, actions and reading load.`}
              </p>
            </section>
            <section>
              <h3>{zh ? '外观与样式适配' : 'Style-agnostic adaptation'}</h3>
              <p>
                {zh
                  ? '此处为中性运动实验台 60fps 样片，仅展示运动结构与物理节奏；实际出片时，配色、线宽、圆角与弹性阻尼会自动适配所选视频样式。'
                  : 'Shown in the Neutral Motion Lab at 60fps to isolate motion choreography; colors, strokes, radii and damping automatically adapt to the selected video style.'}
              </p>
            </section>
          </aside>
        </div>
      </div>
    </dialog>
  );
}
