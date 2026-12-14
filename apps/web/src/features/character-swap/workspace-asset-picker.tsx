'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Plus, X, ZoomIn } from 'lucide-react';
import { AssetThumbnail } from '../creator-ui/asset-thumbnail';
import { fetchProjectFile } from '../creator-projects/creator-api';
import { cn } from '../../lib/utils';

export type WorkspacePickerAsset = {
  id: string;
  fileId: string;
  versionId: string;
  projectId: string | null;
  version: {
    filename: string;
    contentType: string;
    byteSize: number;
  };
};

export type CompactUploadSlot = {
  accept: string;
  label: string;
  uploading?: boolean;
  onSelect: (file: File) => void;
};

export type ActiveExternalAsset = {
  filename: string;
  previewUrl?: string;
  onClear: () => void;
};

type WorkspaceAssetPickerProps = {
  workspaceId: string;
  label: string;
  emptyLabel: string;
  assets: WorkspacePickerAsset[];
  value: string;
  kind: 'image' | 'video';
  onChange: (versionId: string) => void;
  uploadSlot?: CompactUploadSlot;
  activeExternal?: ActiveExternalAsset | null;
  getBadge?: (asset: WorkspacePickerAsset) => string | null;
};

/**
 * Calm, token-styled visual thumbnail picker for workspace library assets.
 * Uses toolbox.css classes with zero inline styles and zero hard-coded colors.
 */
export function WorkspaceAssetPicker({
  workspaceId,
  label,
  emptyLabel,
  assets,
  value,
  kind,
  onChange,
  uploadSlot,
  activeExternal,
  getBadge
}: WorkspaceAssetPickerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewAsset, setPreviewAsset] = useState<WorkspacePickerAsset | null>(null);
  const [externalPreviewOpen, setExternalPreviewOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    if (!previewAsset) {
      setPreviewUrl('');
      setPreviewLoading(false);
      return;
    }
    const controller = new AbortController();
    let objectUrl = '';
    setPreviewLoading(true);
    setPreviewUrl('');
    void fetchProjectFile(
      workspaceId,
      { fileId: previewAsset.fileId, versionId: previewAsset.versionId, referenceId: previewAsset.id },
      controller.signal
    )
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setPreviewLoading(false);
      });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewAsset(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [previewAsset, workspaceId]);

  if (!assets.length && !uploadSlot && !activeExternal) return null;

  const selectedAsset = assets.find((a) => a.versionId === value);

  return (
    <div className="tb-picker">
      <div className="tb-picker__header">
        <span className="tb-picker__label">{label}</span>
        {selectedAsset ? (
          <button
            type="button"
            className="tb-picker__clear"
            onClick={() => onChange('')}
          >
            <X size={12} aria-hidden="true" />
            <span>{emptyLabel}</span>
          </button>
        ) : null}
      </div>

      <div role="listbox" aria-label={label} className="tb-picker__grid">
        {activeExternal ? (
          <div title={activeExternal.filename} className="tb-picker__tile tb-picker__tile--external">
            <div className="tb-picker__thumb">
              {activeExternal.previewUrl ? (
                kind === 'video' ? (
                  <video src={activeExternal.previewUrl} muted playsInline className="tb-picker__media" />
                ) : (
                  <img src={activeExternal.previewUrl} alt={activeExternal.filename} className="tb-picker__media" />
                )
              ) : (
                <span className="tb-picker__loaded-tag">已载入</span>
              )}
              <button
                type="button"
                aria-label="移除当前素材"
                title="移除"
                className="tb-picker__remove-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  activeExternal.onClear();
                }}
              >
                <X size={12} strokeWidth={2.5} aria-hidden="true" />
              </button>
              {activeExternal.previewUrl ? (
                <button
                  type="button"
                  aria-label={`放大预览 ${activeExternal.filename}`}
                  title="放大预览"
                  className="tb-picker__zoom-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExternalPreviewOpen(true);
                  }}
                >
                  <ZoomIn size={12} strokeWidth={2.2} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <span className="tb-picker__name tb-picker__name--external">{activeExternal.filename}</span>
          </div>
        ) : uploadSlot ? (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept={uploadSlot.accept}
              className="tb-sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadSlot.onSelect(f);
                e.currentTarget.value = '';
              }}
            />
            <button
              type="button"
              disabled={uploadSlot.uploading}
              className="tb-picker__upload-tile"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f && !uploadSlot.uploading) uploadSlot.onSelect(f);
              }}
            >
              <div className="tb-picker__upload-icon">
                <Plus size={18} aria-hidden="true" />
              </div>
              <span className="tb-picker__name">
                {uploadSlot.uploading ? '上传中…' : uploadSlot.label}
              </span>
            </button>
          </>
        ) : null}

        {assets.map((asset) => {
          const selected = asset.versionId === value;
          const badge = getBadge?.(asset);
          return (
            <div
              key={asset.versionId}
              role="option"
              tabIndex={0}
              aria-selected={selected}
              title={asset.version.filename}
              className={cn('tb-picker__tile', selected && 'is-selected')}
              onClick={() => onChange(selected ? '' : asset.versionId)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onChange(selected ? '' : asset.versionId);
                }
              }}
            >
              <div className="tb-picker__thumb">
                <AssetThumbnail
                  workspaceId={workspaceId}
                  fileId={asset.fileId}
                  versionId={asset.versionId}
                  referenceId={asset.id}
                  video={kind === 'video'}
                  label={asset.version.filename}
                />
                {badge ? <span className="tb-picker__tag">{badge}</span> : null}
                {selected ? (
                  <span aria-hidden="true" className="tb-picker__check">
                    <Check size={12} strokeWidth={3} />
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-label={`放大预览 ${asset.version.filename}`}
                  title="放大预览"
                  className="tb-picker__zoom-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewAsset(asset);
                  }}
                >
                  <ZoomIn size={12} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </div>
              <span className={cn('tb-picker__name', selected && 'is-selected')}>
                {asset.version.filename}
              </span>
            </div>
          );
        })}
      </div>

      {previewAsset ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewAsset.version.filename}
          className="tb-lightbox"
          onClick={() => setPreviewAsset(null)}
        >
          <div className="tb-lightbox__inner" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              aria-label="关闭预览"
              className="tb-lightbox__close"
              onClick={() => setPreviewAsset(null)}
            >
              <X size={16} />
            </button>
            {previewLoading ? (
              <div className="tb-lightbox__status">正在加载高清原图…</div>
            ) : previewUrl ? (
              kind === 'video' ? (
                <video src={previewUrl} controls autoPlay playsInline className="tb-lightbox__media" />
              ) : (
                <img src={previewUrl} alt={previewAsset.version.filename} className="tb-lightbox__media" />
              )
            ) : (
              <div className="tb-lightbox__status tb-lightbox__status--error">预览加载失败</div>
            )}
            <span className="tb-lightbox__caption">{previewAsset.version.filename}</span>
          </div>
        </div>
      ) : null}

      {externalPreviewOpen && activeExternal?.previewUrl ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeExternal.filename}
          className="tb-lightbox"
          onClick={() => setExternalPreviewOpen(false)}
        >
          <div className="tb-lightbox__inner" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              aria-label="关闭预览"
              className="tb-lightbox__close"
              onClick={() => setExternalPreviewOpen(false)}
            >
              <X size={16} />
            </button>
            <img src={activeExternal.previewUrl} alt={activeExternal.filename} className="tb-lightbox__media" />
            <span className="tb-lightbox__caption">{activeExternal.filename}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
