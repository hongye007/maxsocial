import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { creationPresets, imageCreationPresetIds } from '@maxsocial/shared';
import { Badge } from '../../ui/primitives';

export const referenceVideoTemplates = {} as const;

type ImagePresetId = typeof imageCreationPresetIds[number];
export type LibraryTemplateId = ImagePresetId;
type Translate = (cn: string, en: string) => string;

const sample = (id: string) => '/template-samples/' + id;
const imageSample = (id: ImagePresetId, page: number) => `${sample(id)}-${page}.png`;

type TemplateGuide = {
  ratio: string;
  platforms: readonly [string, string];
  purpose: readonly [string, string];
  materials: readonly [string, string];
  imagePages?: number;
  imageLayouts?: readonly (readonly [string, string])[];
};

const templateGuides: Record<LibraryTemplateId, TemplateGuide> = {
  'single-image-v1': {
    ratio: '4:5',
    platforms: ['小红书 · Instagram', 'Xiaohongshu · Instagram'],
    purpose: ['用一张主图讲清一个观点，附独立配文', 'Present one clear idea in a lead image with separate post copy'],
    materials: [
      '提供一个观点或主题；1 张主图可上传真实截图，也可由 AI 按主题生成。',
      'Provide a topic or thesis; upload a real visual or let AI generate the lead image.',
    ],
    imagePages: 1,
    imageLayouts: [
      ['主图画面', 'Lead image'],
      ['独立配文', 'Separate post copy'],
    ],
  },
  'carousel-v1': {
    ratio: '4:5',
    platforms: ['小红书 · Instagram · LinkedIn', 'Xiaohongshu · Instagram · LinkedIn'],
    purpose: ['把主题拆成 4 页连续滑屏图文，附独立配文', 'Turn one topic into a 4-slide swipeable carousel with separate copy'],
    materials: [
      '提供一个主题或参考链接；可上传多张实拍/截图，缺页也可由 AI 配图。',
      'Provide a topic or URL; upload screenshots or photos, or let AI illustrate missing slides.',
    ],
    imagePages: 4,
    imageLayouts: [
      ['封面页', 'Cover slide'],
      ['论点/步骤页', 'Point / step slides'],
      ['对比或案例页', 'Comparison / example'],
      ['总结收尾页', 'Summary slide'],
    ],
  },
};

function templateName(id: LibraryTemplateId, text: Translate) {
  return text(creationPresets[id].nameZh, creationPresets[id].nameEn);
}

function templateCreateHref(id: LibraryTemplateId) {
  return `/projects?new=1&preset=${id}`;
}

export function templateSearchText(id: LibraryTemplateId) {
  const guide = templateGuides[id];
  const base = [creationPresets[id].nameZh, creationPresets[id].nameEn];
  return [id, ...base, guide.ratio, ...guide.platforms, ...guide.purpose, ...guide.materials].join(' ');
}

/** Legacy Remotion template summaries removed; new video creation uses built-in FilmThemes + html-player. */
export function videoTemplateSummary(_id: string): { ratio: string; purpose: readonly [string, string]; poster: string } | null {
  return null;
}

export function TemplateCard({ id, text, onOpen }: { id: LibraryTemplateId; text: Translate; onOpen: () => void }) {
  const guide = templateGuides[id];
  const name = templateName(id, text);

  return (
    <article className="cw-template-card">
      <button
        type="button"
        className="cw-template-card__cover"
        onClick={onOpen}
        aria-label={text(`预览模板：${name}`, `Preview template: ${name}`)}
      >
        <span className="cw-asset-media-mark cw-image-preset-cover" data-carousel={id === 'carousel-v1' || undefined}>
          {id === 'carousel-v1' &&
            [3, 2].map((page) => (
              <img key={page} className="cw-image-preset-cover-page" loading="lazy" src={imageSample(id, page)} alt="" />
            ))}
          <img className="cw-image-preset-cover-page" loading="lazy" src={imageSample(id, 1)} alt="" />
        </span>
        <span className="cw-template-card__ratio">{guide.ratio}</span>
      </button>

      <div className="cw-template-card__body">
        <div className="cw-template-card__header">
          <button type="button" className="cw-template-card__title" onClick={onOpen}>
            <strong>{name}</strong>
          </button>
          <Badge tone="neutral">{text('图文', 'Image')}</Badge>
        </div>
        <p className="cw-template-card__purpose">{text(...guide.purpose)}</p>
        <p className="cw-template-facts">{text(...guide.platforms)}</p>
      </div>

      <div className="cw-template-card__actions">
        <Link className="cw-asset-control cw-asset-control--primary" href={templateCreateHref(id)}>
          {text('用这个模板创作', 'Use this template')}
        </Link>
        <button type="button" className="cw-asset-control" onClick={onOpen}>
          {text('查看详情', 'Details')}
        </button>
      </div>
    </article>
  );
}

export function TemplatePreview({ id, text, onClose }: { id: LibraryTemplateId; text: Translate; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState(1);
  const name = templateName(id, text);
  const guide = templateGuides[id];

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="cw-asset-dialog"
      aria-label={name}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="cw-asset-dialog-content">
        <header>
          <div className="cw-template-dialog-heading">
            <h2>{name}</h2>
            <Badge tone="neutral">
              {guide.ratio} · {text('图文模板', 'Image template')}
            </Badge>
          </div>
          <button autoFocus type="button" className="cw-asset-control" onClick={() => dialog.current?.close()}>
            {text('关闭', 'Close')}
          </button>
        </header>
        <div className="cw-asset-dialog-body">
          <div className="cw-asset-preview-stage cw-image-preset-stage">
            <img src={imageSample(id, page)} alt={name + ' · ' + page} />
            {(guide.imagePages ?? 1) > 1 && (
              <div className="cw-carousel-preview" role="group" aria-label={text('轮播预览页码', 'Carousel preview pages')}>
                <button
                  type="button"
                  className="cw-asset-control"
                  aria-label={text('上一页', 'Previous page')}
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                {Array.from({ length: guide.imagePages ?? 1 }, (_, index) => (
                  <button
                    key={index}
                    type="button"
                    className="cw-carousel-preview-page"
                    aria-label={text(`第 ${index + 1} 页`, `Page ${index + 1}`)}
                    aria-pressed={page === index + 1}
                    onClick={() => setPage(index + 1)}
                  >
                    <img src={imageSample(id, index + 1)} alt="" />
                  </button>
                ))}
                <button
                  type="button"
                  className="cw-asset-control"
                  aria-label={text('下一页', 'Next page')}
                  disabled={page === (guide.imagePages ?? 1)}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
          <aside className="cw-asset-preview-details">
            <p className="cw-template-detail-lead">{text(...guide.purpose)}</p>
            <div className="cw-template-detail-actions">
              <Link
                className="cw-asset-control cw-asset-control--primary"
                href={templateCreateHref(id)}
                onClick={() => dialog.current?.close()}
              >
                {text('用这个模板创作', 'Use this template')}
              </Link>
            </div>
            <section className="cw-template-requirements">
              <h3>{text('需要准备什么素材', 'What to prepare')}</h3>
              <p>{text(...guide.materials)}</p>
            </section>
            {guide.imageLayouts && (
              <section>
                <h3>{text('支持的版式', 'Supported layouts')}</h3>
                <div className="cw-asset-tags">
                  {guide.imageLayouts.map(([zhLabel, enLabel]) => (
                    <span key={enLabel}>{text(zhLabel, enLabel)}</span>
                  ))}
                </div>
              </section>
            )}
            <section>
              <h3>{text('适用平台与规格', 'Platforms and output')}</h3>
              <p>{text(...guide.platforms)} · {text('每张 1080 × 1350 PNG，附独立配文', '1080 × 1350 PNG per slide, with separate post copy')}</p>
              <p>{text('画风和排版可在创作时按主题调整。', 'Visual style and layout can be adjusted when creating.')}</p>
            </section>
          </aside>
        </div>
      </div>
    </dialog>
  );
}
