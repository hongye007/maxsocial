'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Bookmark, Check, Copy, Download, ExternalLink, Film, Image as ImageIcon, Link2 } from 'lucide-react';

import { inferInspirationIntent, type InspirationIntent } from '@maxsocial/shared';
import {
  createWorkFromInspiration,
  fetchCapturedMediaBlob,
  parseExternalMedia,
  saveExternalMediaAsInspiration,
  type ExternalMediaCaptureRecord,
  type ExternalMediaPlatformKey,
  type InspirationItemRecord
} from '../../lib/api/client';
import { getRuntimeLocale } from '../../lib/i18n';
import { Badge, Button, EmptyState } from '../../ui/primitives';

export function MediaCapturePanel({
  workspaceId,
  onSaved
}: {
  workspaceId: string;
  onSaved: (item: InspirationItemRecord) => void;
}) {
  const [rawInput, setRawInput] = useState('');
  const [result, setResult] = useState<ExternalMediaCaptureRecord | null>(null);
  const [selectedIntent, setSelectedIntent] = useState<InspirationIntent>('topic_source');
  const [coverObjectUrl, setCoverObjectUrl] = useState<string | null>(null);
  const [videoObjectUrl, setVideoObjectUrl] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [downloadingKind, setDownloadingKind] = useState<'cover' | 'video' | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isCreatingWork, setIsCreatingWork] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setCoverObjectUrl(null);
    setVideoObjectUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });

    if (result?.coverDownloadToken) {
      void fetchCapturedMediaBlob(workspaceId, result.coverDownloadToken, true)
        .then((blob) => {
          if (!active) return;
          createdUrl = URL.createObjectURL(blob);
          setCoverObjectUrl(createdUrl);
        })
        .catch(() => {
          // Fallback to direct coverUrl if proxy preview fails.
        });
    }

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [result, workspaceId]);

  useEffect(() => {
    return () => {
      if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
    };
  }, [videoObjectUrl]);

  async function handleParse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = rawInput.trim();
    if (!trimmed) return;

    setIsParsing(true);
    setError(null);
    setNotice(null);
    try {
      const parsed = await parseExternalMedia(workspaceId, trimmed);
      setResult(parsed);
      setSelectedIntent(
        inferInspirationIntent({
          title: parsed.title,
          content: parsed.description,
          tags: parsed.hashtags,
          platform: parsed.platform
        })
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '链接解析失败，请检查链接是否有效。');
    } finally {
      setIsParsing(false);
    }
  }

  async function handleLoadVideoPreview() {
    if (!result?.videoDownloadToken || isLoadingVideo) return;
    setIsLoadingVideo(true);
    setError(null);
    try {
      const blob = await fetchCapturedMediaBlob(workspaceId, result.videoDownloadToken, true);
      setVideoObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '视频预览加载失败。');
    } finally {
      setIsLoadingVideo(false);
    }
  }

  async function handleDownload(kind: 'cover' | 'video') {
    if (!result) return;
    const token = kind === 'video' ? result.videoDownloadToken : result.coverDownloadToken;
    if (!token) return;
    setDownloadingKind(kind);
    setError(null);
    try {
      const blob = await fetchCapturedMediaBlob(workspaceId, token, false);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const safeName = (result.title || result.platform).replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) || 'media';
      link.download = kind === 'video' ? `${safeName}.mp4` : `${safeName}-cover.jpg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '下载失败，请稍后重试。');
    } finally {
      setDownloadingKind(null);
    }
  }

  async function handleCopy(field: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField((cur) => (cur === field ? null : cur)), 1600);
    } catch {
      setError('当前浏览器不允许自动复制，请手动选择复制。');
    }
  }

  async function handleSaveInspiration() {
    if (!result || isSaving) return;
    setIsSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveExternalMediaAsInspiration(workspaceId, result, undefined, selectedIntent);
      onSaved(saved.inspirationItem);
      setNotice(saved.created ? '已存入灵感收件箱，正在后台自动抽取关键帧缩略图。' : '该链接已在灵感收件箱中。');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存灵感失败。');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSaveAndCreateWork() {
    if (!result || isCreatingWork) return;
    setIsCreatingWork(true);
    setError(null);
    try {
      const saved = await saveExternalMediaAsInspiration(workspaceId, result, undefined, selectedIntent);
      onSaved(saved.inspirationItem);
      const intake = await createWorkFromInspiration({
        workspaceId,
        inspirationItemId: saved.inspirationItem.id,
        contentGoal: 'reach'
      });
      window.location.assign(`/works?workId=${encodeURIComponent(intake.project.id)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '创建作品失败。');
      setIsCreatingWork(false);
    }
  }

  const previewCover = coverObjectUrl ?? result?.coverUrl ?? null;

  return (
    <section className="cw-media-capture" aria-label="外部短视频链接解析">
      <form className="cw-media-capture__form" onSubmit={handleParse}>
        <label className="ms-field">
          <span className="ms-field__label">粘贴抖音分享口令或短视频链接（支持抖音 / TikTok / YouTube / 小红书）</span>
          <textarea
            className="ms-input ms-textarea"
            name="rawInput"
            onChange={(event) => setRawInput(event.target.value)}
            placeholder="例如：5.82 复制打开抖音，看看【创作者】... https://v.douyin.com/xxxx/ 或 https://www.youtube.com/watch?v=..."
            rows={3}
            value={rawInput}
          />
        </label>
        <div className="cw-media-capture__bar">
          <span className="cw-media-capture__hint">自动识别分享文案中的链接，提取标题、完整文案、话题词、封面与可下载视频流。</span>
          <Button disabled={!rawInput.trim()} isLoading={isParsing} type="submit" variant="primary">
            <Link2 size={14} aria-hidden="true" />
            <span>解析链接</span>
          </Button>
        </div>
      </form>

      {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
      {notice ? <p className="cw-discovery-saved" role="status">{notice}</p> : null}

      {result ? (
        <article className="cw-media-capture__card">
          <div className="cw-media-capture__media">
            {videoObjectUrl ? (
              <video className="cw-media-capture__video" controls playsInline poster={previewCover ?? undefined} src={videoObjectUrl} />
            ) : previewCover ? (
              <img alt={result.title} className="cw-media-capture__cover" src={previewCover} />
            ) : (
              <div className="cw-media-capture__placeholder">
                <Film size={24} aria-hidden="true" />
                <span>暂无封面预览</span>
              </div>
            )}

            <div className="cw-media-capture__media-actions">
              {result.videoDownloadToken && !videoObjectUrl ? (
                <Button isLoading={isLoadingVideo} onClick={() => void handleLoadVideoPreview()} size="sm" type="button" variant="secondary">
                  <Film size={13} aria-hidden="true" />
                  <span>预览视频</span>
                </Button>
              ) : null}
              {result.videoDownloadToken ? (
                <Button
                  isLoading={downloadingKind === 'video'}
                  onClick={() => void handleDownload('video')}
                  size="sm"
                  type="button"
                  variant="primary"
                >
                  <Download size={13} aria-hidden="true" />
                  <span>下载视频</span>
                </Button>
              ) : null}
              {result.coverDownloadToken ? (
                <Button
                  isLoading={downloadingKind === 'cover'}
                  onClick={() => void handleDownload('cover')}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  <ImageIcon size={13} aria-hidden="true" />
                  <span>下载封面</span>
                </Button>
              ) : null}
            </div>
          </div>

          <div className="cw-media-capture__details">
            <div className="cw-media-capture__meta-row">
              <Badge tone="info">{platformLabel(result.platform)}</Badge>
              {result.authorName ? <span>作者：{result.authorName}</span> : null}
              {result.durationSeconds ? <span>时长：{formatDuration(result.durationSeconds)}</span> : null}
              {result.metrics.viewCount ? <span>播放 {formatCompact(result.metrics.viewCount)}</span> : null}
              {result.metrics.likeCount ? <span>点赞 {formatCompact(result.metrics.likeCount)}</span> : null}
              {result.metrics.commentCount ? <span>评论 {formatCompact(result.metrics.commentCount)}</span> : null}
              {result.metrics.collectCount ? <span>收藏 {formatCompact(result.metrics.collectCount)}</span> : null}
              {result.metrics.shareCount ? <span>分享 {formatCompact(result.metrics.shareCount)}</span> : null}
            </div>

            <div className="cw-media-capture__field">
              <div className="cw-media-capture__field-head">
                <strong>标题</strong>
                <button className="cw-media-capture__copy" onClick={() => void handleCopy('title', result.title)} type="button">
                  {copiedField === 'title' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  <span>{copiedField === 'title' ? '已复制' : '复制'}</span>
                </button>
              </div>
              <p className="cw-media-capture__title">{result.title}</p>
            </div>

            <div className="cw-media-capture__field">
              <div className="cw-media-capture__field-head">
                <strong>文案正文</strong>
                <button className="cw-media-capture__copy" onClick={() => void handleCopy('desc', result.description)} type="button">
                  {copiedField === 'desc' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  <span>{copiedField === 'desc' ? '已复制' : '复制全文'}</span>
                </button>
              </div>
              <p className="cw-media-capture__desc">{result.description}</p>
            </div>

            {result.hashtags.length > 0 ? (
              <div className="cw-media-capture__field">
                <div className="cw-media-capture__field-head">
                  <strong>话题词 ({result.hashtags.length})</strong>
                  <button
                    className="cw-media-capture__copy"
                    onClick={() => void handleCopy('tags', result.hashtags.map((tag) => `#${tag}`).join(' '))}
                    type="button"
                  >
                    {copiedField === 'tags' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    <span>{copiedField === 'tags' ? '已复制' : '复制话题'}</span>
                  </button>
                </div>
                <div className="cw-media-capture__tags">
                  {result.hashtags.map((tag) => (
                    <Badge key={tag} tone="neutral">#{tag}</Badge>
                  ))}
                </div>
              </div>
            ) : null}

            {result.limitations.length > 0 ? (
              <p className="cw-media-capture__note">{result.limitations.join(' ')}</p>
            ) : null}

            <div className="cw-media-capture__field">
              <div className="cw-media-capture__field-head">
                <strong>入库用途分类</strong>
              </div>
              <div className="ms-trend-radar-tabs" role="group" aria-label="入库用途分类">
                {(
                  [
                    ['replicate_subject', '人物/动作复刻'],
                    ['deconstruct_style', '风格/爆款复盘'],
                    ['topic_source', '选题与证据'],
                    ['raw_broll', '素材参考']
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selectedIntent === key}
                    onClick={() => setSelectedIntent(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="cw-media-capture__footer">
              <Button isLoading={isSaving} onClick={() => void handleSaveInspiration()} size="sm" type="button" variant="primary">
                <Bookmark size={13} aria-hidden="true" />
                <span>存入灵感收件箱</span>
              </Button>
              <Button isLoading={isCreatingWork} onClick={() => void handleSaveAndCreateWork()} size="sm" type="button" variant="secondary">
                <span>保存并创建作品</span>
              </Button>
              <a className="cw-discovery-status-link" href={result.sourceUrl} rel="noreferrer" target="_blank">
                <ExternalLink size={13} aria-hidden="true" />
                <span>打开原链接</span>
              </a>
            </div>
          </div>
        </article>
      ) : (
        <EmptyState
          title="粘贴链接即可拆解素材"
          description="支持抖音分享口令、抖音直链、TikTok、YouTube、小红书、微信视频号与快手链接，解析后可预览封面与视频、下载文件或一键转存到灵感收件箱。"
        />
      )}
    </section>
  );
}

function platformLabel(platform: ExternalMediaPlatformKey) {
  if (platform === 'douyin') return '抖音';
  if (platform === 'tiktok') return 'TikTok';
  if (platform === 'youtube') return 'YouTube';
  if (platform === 'wechat_channels') return '视频号';
  if (platform === 'kuaishou') return '快手';
  return '小红书';
}

function formatDuration(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${secs}s`;
}

function formatCompact(value: number) {
  return new Intl.NumberFormat(getRuntimeLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}
