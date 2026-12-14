'use client';

import Link from 'next/link';
import { Check, Copy, Download, Image as ImageIcon, Package, Save, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { exportOfflineHandoff, fetchOfflineHandoff } from '../../lib/api/client';
import { Button } from '../../ui/primitives';
import { creatorBase, creatorCommand, fetchProjectFile } from './creator-api';
import { AiCoverGenerator } from './ai-cover-generator';
import { extractCarouselFramesFromBlob, type ExtractedCoverFrame } from './cover-frame-extractor';
import {
  carouselSlideCount,
  defaultDeliveryFormat,
  formatReleaseClipboardText,
  releasePlatformLabel,
  releasePlatformSpecHint,
  type ReleaseDeliveryFormat
} from './release-kit-model';

export type ReleaseStyleOption = {
  styleId: 'hook' | 'direct' | 'conversational';
  styleLabel: string;
  title: string;
  body: string;
};

export type ConversationReleaseRef = {
  packageId: string;
  status: string;
  videoVersionId: string;
  current: boolean;
  createdAt: string;
  jobs: Array<{ id: string; platform: string | null; status: string; provider: string }>;
  checklist: Array<{ key: string; label: string; checked: boolean }>;
  items: Array<{ platform: string; title: string; body: string; styleOptions?: ReleaseStyleOption[] }>;
};

type ReleaseVideoSource = {
  referenceId: string;
  fileId: string;
  versionId: string;
  filename: string;
};

const selectablePlatforms = ['youtube', 'tiktok', 'xiaohongshu', 'douyin', 'wechat_channels', 'facebook', 'x', 'bilibili', 'wechat_official', 'telegram'] as const;

export function ConversationRelease({
  release,
  workspaceId,
  projectId,
  video,
  zh,
  onPrepareRelease,
  onUpdated,
}: {
  release: ConversationReleaseRef;
  workspaceId: string;
  projectId: string;
  video?: ReleaseVideoSource | null;
  zh: boolean;
  onPrepareRelease?: (versionId: string, testOnly?: boolean, platforms?: string[]) => Promise<unknown>;
  onUpdated?: () => Promise<unknown>;
}) {
  const test = release.checklist.find((item) => item.key === 'local_test_only');
  const [selectedPlatform, setSelectedPlatform] = useState(release.items[0]?.platform ?? '');
  const [draftTitle, setDraftTitle] = useState(release.items[0]?.title ?? '');
  const [draftBody, setDraftBody] = useState(release.items[0]?.body ?? '');
  const [selectedStyleId, setSelectedStyleId] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [savingCopy, setSavingCopy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedPlatform, setCopiedPlatform] = useState('');
  const [exporting, setExporting] = useState(false);
  const [coverStudioOpen, setCoverStudioOpen] = useState(false);
  const [deliveryFormats, setDeliveryFormats] = useState<Record<string, ReleaseDeliveryFormat>>({});
  const [carouselLoading, setCarouselLoading] = useState(false);
  const [carouselByPlatform, setCarouselByPlatform] = useState<Record<string, ExtractedCoverFrame[]>>({});
  const [selectedCarouselByPlatform, setSelectedCarouselByPlatform] = useState<Record<string, number[]>>({});
  const [editingPlatforms, setEditingPlatforms] = useState(false);
  const [pickedPlatforms, setPickedPlatforms] = useState<string[]>(() => release.items.map((item) => item.platform));
  const [rebuilding, setRebuilding] = useState(false);
  const [actionError, setActionError] = useState('');

  const visibleItems = release.items.filter(
    (item) => !release.jobs.some((job) => job.platform === item.platform && job.status === 'cancelled')
  );
  const activeItem = visibleItems.find((item) => item.platform === selectedPlatform) ?? visibleItems[0];
  const activeFormat: ReleaseDeliveryFormat = activeItem
    ? (deliveryFormats[activeItem.platform] ?? defaultDeliveryFormat(activeItem.platform))
    : 'video';
  const carouselFrames = activeItem ? (carouselByPlatform[activeItem.platform] ?? []) : [];
  const selectedCarouselIndexes = activeItem ? (selectedCarouselByPlatform[activeItem.platform] ?? []) : [];
  const recommendedImageText = activeItem ? defaultDeliveryFormat(activeItem.platform) === 'image_text' : false;
  const canExtractCover = Boolean(video?.fileId && video?.versionId && video?.referenceId);

  useEffect(() => {
    setPickedPlatforms(release.items.map((item) => item.platform));
  }, [release.packageId, release.items]);

  useEffect(() => {
    if (!activeItem) return;
    setSelectedPlatform(activeItem.platform);
    setDraftTitle(activeItem.title);
    setDraftBody(activeItem.body);
    const matchedStyle = activeItem.styleOptions?.find(
      (option) => option.title.trim() === activeItem.title.trim() && option.body.trim() === activeItem.body.trim()
    );
    setSelectedStyleId(matchedStyle?.styleId ?? '');
    setDirty(false);
  }, [activeItem?.platform, activeItem?.title, activeItem?.body, release.packageId]);

  function switchPlatform(platform: string) {
    const next = release.items.find((item) => item.platform === platform);
    if (!next) return;
    setSelectedPlatform(platform);
    setDraftTitle(next.title);
    setDraftBody(next.body);
    const matched = next.styleOptions?.find(
      (option) => option.title.trim() === next.title.trim() && option.body.trim() === next.body.trim()
    );
    setSelectedStyleId(matched?.styleId ?? '');
    setDirty(false);
    setSavedNotice(false);
  }

  function applyStyle(option: ReleaseStyleOption) {
    setSelectedStyleId(option.styleId);
    setDraftTitle(option.title);
    setDraftBody(option.body);
    setDirty(true);
    setSavedNotice(false);
  }

  async function savePlatformCopy() {
    if (!activeItem || savingCopy) return;
    setSavingCopy(true);
    setActionError('');
    try {
      await creatorCommand(
        creatorBase(workspaceId, projectId) + `/release-packages/${release.packageId}/items`,
        { platform: activeItem.platform, title: draftTitle.trim(), body: draftBody.trim() },
        crypto.randomUUID()
      );
      setDirty(false);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2500);
      await onUpdated?.();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : (zh ? '保存文案失败，请重试。' : 'Could not save copy.'));
    } finally {
      setSavingCopy(false);
    }
  }

  async function copyPlatformCopy() {
    if (!activeItem) return;
    setActionError('');
    try {
      await navigator.clipboard.writeText(
        formatReleaseClipboardText({ platform: activeItem.platform, title: draftTitle, body: draftBody })
      );
      setCopiedPlatform(activeItem.platform);
      window.setTimeout(() => setCopiedPlatform((current) => (current === activeItem.platform ? '' : current)), 2000);
    } catch {
      setActionError(zh ? '复制失败，请手动选中文本复制。' : 'Could not copy automatically. Select and copy the text manually.');
    }
  }

  function togglePickedPlatform(platform: string) {
    setPickedPlatforms((current) =>
      current.includes(platform) ? current.filter((item) => item !== platform) : [...current, platform]
    );
  }

  async function rebuildForPlatforms() {
    if (!onPrepareRelease || !pickedPlatforms.length || rebuilding) return;
    setRebuilding(true);
    setActionError('');
    try {
      await onPrepareRelease(release.videoVersionId, Boolean(test), pickedPlatforms);
      setEditingPlatforms(false);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : (zh ? '更新目标平台失败，请重试。' : 'Could not update target platforms.'));
    } finally {
      setRebuilding(false);
    }
  }

  async function exportAndDownloadOfflinePackage() {
    if (exporting) return;
    setExporting(true);
    setActionError('');
    try {
      const exported = await exportOfflineHandoff(workspaceId, release.packageId, crypto.randomUUID());
      const blob = await fetchOfflineHandoff(workspaceId, exported.exportId);
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.download = exported.filename;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(href), 5000);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : (zh ? '离线发布包导出失败，请稍后重试。' : 'Offline package export failed.'));
    } finally {
      setExporting(false);
    }
  }

  async function generateImageTextCarousel() {
    if (!video || !activeItem || carouselLoading) return;
    setCarouselLoading(true);
    setActionError('');
    try {
      const count = carouselSlideCount(activeItem.platform);
      const blob = await fetchProjectFile(workspaceId, video);
      const frames = await extractCarouselFramesFromBlob(blob, count);
      const key = activeItem.platform;
      setCarouselByPlatform((current) => ({ ...current, [key]: frames }));
      setSelectedCarouselByPlatform((current) => ({ ...current, [key]: frames.map((_, index) => index) }));
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : (zh ? '视频转图文抽帧失败，请稍后重试。' : 'Could not extract image-text slides.'));
    } finally {
      setCarouselLoading(false);
    }
  }

  function toggleCarouselSlide(index: number) {
    if (!activeItem) return;
    const key = activeItem.platform;
    setSelectedCarouselByPlatform((current) => {
      const list = current[key] ?? [];
      const next = list.includes(index) ? list.filter((item) => item !== index) : [...list, index].sort((a, b) => a - b);
      return { ...current, [key]: next };
    });
  }

  function downloadSelectedCarousel() {
    if (!activeItem || !selectedCarouselIndexes.length) return;
    const baseName = `${activeItem.platform}-${(video?.filename ?? 'post').replace(/\.mp4$/i, '')}`;
    selectedCarouselIndexes.forEach((frameIndex, order) => {
      const frame = carouselFrames[frameIndex];
      if (!frame) return;
      window.setTimeout(() => {
        const anchor = document.createElement('a');
        anchor.href = frame.dataUrl;
        anchor.download = `${baseName}-slide-${String(order + 1).padStart(2, '0')}.png`;
        anchor.click();
      }, order * 180);
    });
  }

  return (
    <section id="conversation-release" tabIndex={-1} className="cw-conversation-video cw-release-kit" aria-label={zh ? '发布包和任务' : 'Release package and tasks'}>
      <header>
        <strong>
          {release.current
            ? (zh ? '发布套件已准备' : 'Release kit prepared')
            : (zh ? '此前的发布包和任务' : 'Previous release package and tasks')}
        </strong>
        {release.current && (
          <div className="ms-row-actions">
            {onPrepareRelease && (
              <Button size="sm" variant="ghost" onClick={() => setEditingPlatforms((value) => !value)}>
                <SlidersHorizontal size={14} aria-hidden="true" />
                {zh ? '选择发布平台' : 'Choose platforms'}
              </Button>
            )}
            <Button size="sm" variant="secondary" isLoading={exporting} onClick={() => void exportAndDownloadOfflinePackage()}>
              <Package size={14} aria-hidden="true" />
              {zh ? '导出离线发布包' : 'Export offline package'}
            </Button>
            <Button
              size="sm"
              variant={coverStudioOpen ? 'primary' : 'secondary'}
              onClick={() => setCoverStudioOpen((open) => !open)}
            >
              <Sparkles size={14} aria-hidden="true" />
              {zh ? 'AI 生成封面' : 'AI Cover'}
            </Button>
          </div>
        )}
      </header>
      {test && <p>{test.label}</p>}

      {editingPlatforms && onPrepareRelease && (
        <div className="cw-release-kit__copy">
          <div className="cw-release-kit__copy-header">
            <strong>{zh ? '勾选目标发布平台' : 'Select target platforms'}</strong>
            <Button size="sm" variant="primary" isLoading={rebuilding} disabled={!pickedPlatforms.length} onClick={() => void rebuildForPlatforms()}>
              {zh ? '按所选平台生成物料' : 'Prepare selected platforms'}
            </Button>
          </div>
          <div className="cw-asset-filters cw-release-kit__tabs">
            {selectablePlatforms.map((platform) => {
              const checked = pickedPlatforms.includes(platform);
              return (
                <button
                  key={platform}
                  type="button"
                  aria-pressed={checked}
                  className={checked ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
                  onClick={() => togglePickedPlatform(platform)}
                >
                  {releasePlatformLabel(platform, zh)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {visibleItems.length > 0 && (
        <div className="cw-release-kit__platforms">
          <div className="cw-release-kit__platform-tabs" role="tablist" aria-label={zh ? '平台发布文案' : 'Platform release copy'}>
            {visibleItems.map((item) => {
              const selected = activeItem?.platform === item.platform;
              return (
                <button
                  key={item.platform}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="cw-release-kit__platform-tab"
                  onClick={() => switchPlatform(item.platform)}
                >
                  {releasePlatformLabel(item.platform, zh)}
                </button>
              );
            })}
          </div>
          {activeItem && (
            <div className="cw-release-kit__copy" role="tabpanel">
              <div className="cw-release-kit__format-row">
                <small>{zh ? '该平台发布形式' : 'Delivery format'}</small>
                <div className="cw-asset-filters cw-release-kit__tabs">
                  <button
                    type="button"
                    aria-pressed={activeFormat === 'video'}
                    className={activeFormat === 'video' ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
                    onClick={() => setDeliveryFormats((current) => ({ ...current, [activeItem.platform]: 'video' }))}
                  >
                    {zh ? '视频发布（MP4 + 封面）' : 'Video (MP4 + cover)'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeFormat === 'image_text'}
                    className={activeFormat === 'image_text' ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
                    onClick={() => setDeliveryFormats((current) => ({ ...current, [activeItem.platform]: 'image_text' }))}
                  >
                    {zh
                      ? (recommendedImageText ? '视频转图文（推荐）' : '视频转图文（组图）')
                      : (recommendedImageText ? 'Video to Image-Text (Recommended)' : 'Video to Image-Text')}
                  </button>
                </div>
              </div>
              {activeFormat === 'image_text' && canExtractCover && (
                <div className="cw-release-kit__carousel-box">
                  <div className="cw-release-kit__copy-header">
                    <div>
                      <strong>{zh ? '视频转图文配图（自动抽关键帧）' : 'Image-text slides from video'}</strong>
                      <small className="cw-release-kit__spec-hint">
                        {zh
                          ? ` ${releasePlatformLabel(activeItem.platform, true)}建议配 ${carouselSlideCount(activeItem.platform)} 张关键画面，可勾选保留后一键打包下载。`
                          : ` Recommended ${carouselSlideCount(activeItem.platform)} key frames for ${releasePlatformLabel(activeItem.platform, false)}.`}
                      </small>
                    </div>
                    <div className="ms-row-actions">
                      <Button size="sm" variant="secondary" isLoading={carouselLoading} onClick={() => void generateImageTextCarousel()}>
                        <ImageIcon size={14} aria-hidden="true" />
                        {carouselFrames.length ? (zh ? '重新提取组图' : 'Re-extract slides') : (zh ? `一键提取 ${carouselSlideCount(activeItem.platform)} 张图文配图` : `Extract ${carouselSlideCount(activeItem.platform)} slides`)}
                      </Button>
                      {selectedCarouselIndexes.length > 0 && (
                        <Button size="sm" variant="primary" onClick={downloadSelectedCarousel}>
                          <Download size={14} aria-hidden="true" />
                          {zh ? `下载已选 ${selectedCarouselIndexes.length} 张 PNG` : `Download ${selectedCarouselIndexes.length} PNGs`}
                        </Button>
                      )}
                    </div>
                  </div>
                  {carouselFrames.length > 0 && (
                    <div className="cw-release-kit__carousel-grid">
                      {carouselFrames.map((frame, index) => {
                        const checked = selectedCarouselIndexes.includes(index);
                        return (
                          <button
                            key={frame.timeSeconds}
                            type="button"
                            className="cw-release-kit__cover-option"
                            data-selected={checked ? 'true' : undefined}
                            onClick={() => toggleCarouselSlide(index)}
                          >
                            <span className="cw-release-kit__cover-thumb">
                              <img src={frame.dataUrl} alt={zh ? `图文第 ${index + 1} 张（${frame.timeSeconds}s）` : `Slide ${index + 1} (${frame.timeSeconds}s)`} />
                              <span className="cw-release-kit__cover-check" aria-hidden="true">
                                {checked && <Check size={11} strokeWidth={2.5} />}
                              </span>
                            </span>
                            <small>{zh ? `图${index + 1} · ${frame.timeSeconds}s` : `#${index + 1} · ${frame.timeSeconds}s`}</small>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              {activeItem.styleOptions && activeItem.styleOptions.length > 0 && (
                <div className="cw-release-kit__styles">
                  <div className="cw-release-kit__copy-header">
                    <small>{zh ? '文案风格备选' : 'Copy styles'}</small>
                    {releasePlatformSpecHint(activeItem.platform, zh) && (
                      <small className="cw-release-kit__spec-hint">
                        {releasePlatformLabel(activeItem.platform, zh)} · {releasePlatformSpecHint(activeItem.platform, zh)}
                      </small>
                    )}
                  </div>
                  <div className="cw-asset-filters cw-release-kit__tabs">
                    {activeItem.styleOptions.map((option) => (
                      <button
                        key={option.styleId}
                        type="button"
                        aria-pressed={selectedStyleId === option.styleId}
                        className={selectedStyleId === option.styleId ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
                        onClick={() => applyStyle(option)}
                      >
                        {option.styleLabel}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <label className="ms-field">
                <span className="ms-field__label">{zh ? '发布标题' : 'Title'}</span>
                <input
                  className="ms-input"
                  value={draftTitle}
                  onChange={(event) => { setDraftTitle(event.target.value); setDirty(true); setSavedNotice(false); }}
                />
              </label>
              <label className="ms-field">
                <span className="ms-field__label">{zh ? '发布正文 / 简介' : 'Body / Description'}</span>
                <textarea
                  className="ms-textarea"
                  rows={5}
                  value={draftBody}
                  onChange={(event) => { setDraftBody(event.target.value); setDirty(true); setSavedNotice(false); }}
                />
              </label>
              <div className="cw-release-kit__copy-header">
                <div className="ms-row-actions">
                  {dirty ? (
                    <Button size="sm" variant="primary" isLoading={savingCopy} onClick={() => void savePlatformCopy()}>
                      <Save size={14} aria-hidden="true" />
                      {zh ? '保存修改' : 'Save changes'}
                    </Button>
                  ) : (
                    <Link className="ms-button ms-button--primary ms-button--sm" href={`/publishing?workId=${encodeURIComponent(projectId)}`}>
                      <span>{zh ? '前往发布中心发布 →' : 'Publish in Publishing →'}</span>
                    </Link>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => void copyPlatformCopy()}>
                    {copiedPlatform === activeItem.platform ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    {copiedPlatform === activeItem.platform ? (zh ? '已复制' : 'Copied') : (zh ? '复制标题与正文' : 'Copy title & text')}
                  </Button>
                </div>
                {savedNotice && <small>{zh ? '已同步到发布包' : 'Synced to release package'}</small>}
              </div>
            </div>
          )}
        </div>
      )}

      {coverStudioOpen && (
        <AiCoverGenerator
          workspaceId={workspaceId}
          projectId={projectId}
          platform={activeItem?.platform}
          platformLabel={activeItem ? releasePlatformLabel(activeItem.platform, zh) : undefined}
          contentType={activeFormat === 'image_text' ? 'image' : 'video'}
          title={draftTitle}
          body={draftBody}
          onSaved={async () => {
            await onUpdated?.();
          }}
        />
      )}

      {actionError && <p className="ms-inline-error" role="alert">{actionError}</p>}

      <footer className="cw-release-kit__footer">
        <Link href={`/publishing?workId=${encodeURIComponent(projectId)}`}>
          {zh ? '在发布中心管理（作品视角）' : 'Manage in Publishing'}
        </Link>
        <Link href="/publishing?view=platforms">
          {zh ? '按平台查看' : 'Platform view'}
        </Link>
        <Link href="/publishing?view=calendar">
          {zh ? '发布日历' : 'Calendar'}
        </Link>
      </footer>
    </section>
  );
}
