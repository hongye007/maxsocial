'use client';

import { useEffect, useState } from 'react';
import { Film, Image as ImageIcon, Loader2, Sparkles, X, ZoomIn } from 'lucide-react';
import type { InspirationIntent, InspirationSmartThumbnail } from '@maxsocial/shared';
import { fetchInspirationThumbnailBlob } from '../../lib/api/client';

function formatTimestamp(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  const sec = ms / 1000;
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

export async function extractCandidateFramesFromVideoBlob(
  videoBlob: Blob,
  intent: InspirationIntent
): Promise<{
  selectedIndex: number;
  candidates: Array<{
    index: number;
    timestampMs: number;
    score: number;
    width: number;
    height: number;
    dataBase64: string;
  }>;
}> {
  const objectUrl = URL.createObjectURL(videoBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('视频元数据加载超时')), 12_000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('浏览器无法解码该视频格式'));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
    const vw = video.videoWidth || 720;
    const vh = video.videoHeight || 1280;
    const targetW = Math.min(480, vw);
    const targetH = Math.max(2, Math.round((vh / vw) * targetW));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 上下文不可用');

    const anchors =
      intent === 'replicate_subject'
        ? [0.16, 0.28, 0.42, 0.56, 0.7, 0.82]
        : intent === 'deconstruct_style'
          ? [0.09, 0.19, 0.33, 0.48, 0.64, 0.78]
          : [0.12, 0.24, 0.38, 0.52, 0.68, 0.82];

    const timestamps = duration < 1.5
      ? [Math.max(0, duration * 0.4)]
      : anchors.map((ratio) => Math.min(Math.max(0.25, duration * ratio), Math.max(0.25, duration - 0.25)));

    const candidates: Array<{
      index: number;
      timestampMs: number;
      score: number;
      width: number;
      height: number;
      dataBase64: string;
    }> = [];

    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i]!;
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 3500);
        const onSeeked = () => {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        try {
          video.currentTime = ts;
        } catch {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        }
      });

      ctx.drawImage(video, 0, 0, targetW, targetH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
      const approxBytes = Math.floor((base64.length * 3) / 4);

      const pos = timestamps.length <= 1 ? 0.5 : i / (timestamps.length - 1);
      const detailScore = approxBytes <= 1500 ? 0 : Math.min(100, (approxBytes / 38000) * 80);
      const posBias =
        intent === 'replicate_subject'
          ? Math.max(0, (1 - Math.abs(pos - 0.45) * 1.4) * 14)
          : intent === 'deconstruct_style'
            ? Math.max(0, (1 - Math.abs(pos - 0.28) * 1.3) * 14)
            : Math.max(0, (1 - Math.abs(pos - 0.35) * 1.2) * 10);

      candidates.push({
        index: i,
        timestampMs: Math.round(ts * 1000),
        score: Number((detailScore + posBias).toFixed(2)),
        width: vw,
        height: vh,
        dataBase64: base64
      });
    }

    let bestIdx = 0;
    for (const c of candidates) {
      if (c.score > (candidates[bestIdx]?.score ?? -1)) {
        bestIdx = c.index;
      }
    }

    return { selectedIndex: bestIdx, candidates };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export function InspirationThumbnail({
  workspaceId,
  itemId,
  title,
  smartThumbnail,
  fallbackCoverUrl,
  extracting,
  statusError,
  onExtract,
  onSelectCandidate,
  zh
}: {
  workspaceId: string;
  itemId: string;
  title: string;
  smartThumbnail: InspirationSmartThumbnail | null;
  fallbackCoverUrl: string | null;
  extracting: boolean;
  statusError?: string;
  onExtract: () => void;
  onSelectCandidate: (index: number) => void;
  zh: boolean;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [candidateUrls, setCandidateUrls] = useState<Record<number, string>>({});

  const thumbKey = `${itemId}:${smartThumbnail?.updatedAt ?? ''}:${smartThumbnail?.selectedIndex ?? ''}`;

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (!smartThumbnail) {
      setThumbUrl(null);
      return;
    }

    void fetchInspirationThumbnailBlob(workspaceId, itemId).then((blob) => {
      if (!active || !blob) return;
      createdUrl = URL.createObjectURL(blob);
      setThumbUrl(createdUrl);
    });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [workspaceId, itemId, thumbKey, smartThumbnail]);

  useEffect(() => {
    if ((!pickerOpen && !lightboxOpen) || !smartThumbnail || smartThumbnail.candidates.length === 0) return;
    let active = true;
    const created: string[] = [];

    void Promise.all(
      smartThumbnail.candidates.map(async (cand) => {
        const blob = await fetchInspirationThumbnailBlob(workspaceId, itemId, cand.index);
        if (!active || !blob) return;
        const url = URL.createObjectURL(blob);
        created.push(url);
        setCandidateUrls((prev) => ({ ...prev, [cand.index]: url }));
      })
    );

    return () => {
      active = false;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [pickerOpen, lightboxOpen, workspaceId, itemId, smartThumbnail]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  const displaySrc = thumbUrl ?? fallbackCoverUrl;
  const hasCandidates = Boolean(smartThumbnail && smartThumbnail.candidates.length > 1);

  return (
    <div className="cw-thumb-col">
      <div className="cw-thumb-frame">
        {displaySrc ? (
          <button
            type="button"
            className="cw-thumb-zoom-trigger"
            onClick={() => setLightboxOpen(true)}
            title={zh ? '点击放大预览' : 'Click to zoom'}
          >
            <img src={displaySrc} alt={title} className="cw-thumb-img" />
            <span className="cw-thumb-zoom-hint" aria-hidden="true">
              <ZoomIn size={13} />
            </span>
          </button>
        ) : (
          <div className="cw-thumb-empty">
            <Film size={18} aria-hidden="true" />
            <span>{zh ? '暂无缩略图' : 'No thumb'}</span>
          </div>
        )}

        {smartThumbnail?.selectedTimestampMs != null ? (
          <span className="cw-thumb-ts">{formatTimestamp(smartThumbnail.selectedTimestampMs)}</span>
        ) : null}

        <div className="cw-thumb-overlay-bar" data-always={!displaySrc || pickerOpen || extracting || undefined}>
          <button
            type="button"
            className="cw-thumb-overlay-btn"
            disabled={extracting}
            onClick={onExtract}
            title={zh ? '自动抽取 6 张候选关键帧并选最佳帧' : 'Extract smart keyframe'}
          >
            {extracting ? <Loader2 size={10} className="cw-spin" aria-hidden="true" /> : <Sparkles size={10} aria-hidden="true" />}
            <span>{extracting ? (zh ? '抽帧' : 'Busy') : (displaySrc ? (zh ? '重抽' : 'Re') : (zh ? '关键帧' : 'Frame'))}</span>
          </button>

          {hasCandidates ? (
            <button
              type="button"
              className="cw-thumb-overlay-btn"
              data-active={pickerOpen || undefined}
              onClick={() => setPickerOpen((open) => !open)}
              title={zh ? '从 6 张候选帧里切换封面' : 'Pick another frame'}
            >
              <ImageIcon size={10} aria-hidden="true" />
              <span>{zh ? '换帧' : 'Pick'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {statusError ? (
        <p className="cw-thumb-err" role="alert" title={statusError}>
          {statusError}
        </p>
      ) : null}

      {pickerOpen && smartThumbnail && smartThumbnail.candidates.length > 0 ? (
        <div className="cw-thumb-picker" role="group" aria-label={zh ? '选择候选关键帧' : 'Choose keyframe'}>
          {smartThumbnail.candidates.map((cand) => {
            const isSelected = cand.index === smartThumbnail.selectedIndex;
            const src = candidateUrls[cand.index];
            return (
              <button
                key={cand.index}
                type="button"
                className="cw-thumb-cand"
                data-selected={isSelected || undefined}
                title={formatTimestamp(cand.timestampMs)}
                onClick={() => {
                  onSelectCandidate(cand.index);
                  setPickerOpen(false);
                }}
              >
                {src ? (
                  <img src={src} alt={`#${cand.index + 1}`} />
                ) : (
                  <span>#{cand.index + 1}</span>
                )}
              </button>
            );
          })}
        </div>
      ) : null}

      {lightboxOpen && displaySrc ? (
        <div
          className="cw-thumb-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={() => setLightboxOpen(false)}
        >
          <div className="cw-thumb-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <div className="cw-thumb-lightbox-head">
              <div className="cw-thumb-lightbox-title">
                <strong>{title}</strong>
                {smartThumbnail?.selectedTimestampMs != null ? (
                  <span>{formatTimestamp(smartThumbnail.selectedTimestampMs)}</span>
                ) : null}
              </div>
              <button
                type="button"
                className="cw-thumb-lightbox-close"
                aria-label={zh ? '关闭预览' : 'Close preview'}
                onClick={() => setLightboxOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="cw-thumb-lightbox-stage">
              <img src={displaySrc} alt={title} />
            </div>
            {smartThumbnail && smartThumbnail.candidates.length > 1 ? (
              <div className="cw-thumb-lightbox-strip">
                {smartThumbnail.candidates.map((cand) => {
                  const isSelected = cand.index === smartThumbnail.selectedIndex;
                  const src = candidateUrls[cand.index];
                  return (
                    <button
                      key={cand.index}
                      type="button"
                      className="cw-thumb-lightbox-cand"
                      data-selected={isSelected || undefined}
                      onClick={() => onSelectCandidate(cand.index)}
                    >
                      {src ? <img src={src} alt={`#${cand.index + 1}`} /> : <span>#{cand.index + 1}</span>}
                      <em>{formatTimestamp(cand.timestampMs)}</em>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
