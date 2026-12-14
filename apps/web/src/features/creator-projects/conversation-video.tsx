'use client';

import Link from 'next/link';
import { Download, Film, Mic, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/primitives';
import { ComposerDecisionActions, useComposerDecision } from '../../ui/patterns/composer-decision';
import { creatorBase, creatorCommand, fetchProjectFile } from './creator-api';

type ReviewDecision = 'approved' | 'changes_requested';

export type ConversationVideoRef = {
  referenceId: string; fileId: string; versionId: string; filename: string; ordinal: number; createdAt: string; finalCandidate?: boolean;
  review?: { decision: ReviewDecision; note: string } | null;
};

export function ConversationVideo({ video, workspaceId, projectId, zh, onReviewed, onRequestChanges, onPrepareRelease, onNarrate, onRevoice, releasePrepared }: {
  video: ConversationVideoRef; workspaceId: string; projectId: string; zh: boolean;
  onReviewed: () => Promise<unknown>; onRequestChanges: () => void;
  onPrepareRelease?: (versionId: string, testOnly?: boolean) => Promise<unknown>; onNarrate?: () => Promise<unknown>;
  onRevoice?: (voiceId?: string, voiceName?: string) => Promise<unknown>;
  releasePrepared?: boolean;
}) {
  const [url, setUrl] = useState('');
  const { execute } = useComposerDecision();
  const decisionKey = `video:${video.versionId}`;
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [saving, setSaving] = useState(false);
  const [revoiceOpen, setRevoiceOpen] = useState(false);
  const [voiceIdInput, setVoiceIdInput] = useState('');
  const [voiceNameInput, setVoiceNameInput] = useState('');
  const player = useRef<HTMLVideoElement>(null);
  const pendingSeek = useRef<number | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  useEffect(() => {
    const onSeek = (event: Event) => {
      const seconds = (event as CustomEvent<{ seconds?: number }>).detail?.seconds;
      if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return;
      if (player.current && url) {
        player.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        player.current.currentTime = seconds;
        void player.current.play().catch(() => undefined);
      } else {
        pendingSeek.current = seconds;
        void play();
      }
    };
    window.addEventListener('maxsocial:seek-preview', onSeek);
    return () => window.removeEventListener('maxsocial:seek-preview', onSeek);
  }, [url]);

  async function play() {
    if (loading) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const blob = await fetchProjectFile(workspaceId, video, controller.signal);
      if (!controller.signal.aborted) setUrl(URL.createObjectURL(blob));
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  async function downloadVideo() {
    if (downloading) return;
    setDownloading(true);
    setReviewError('');
    try {
      const blob = await fetchProjectFile(workspaceId, video);
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.download = video.filename.endsWith('.mp4') ? video.filename : `${video.filename}.mp4`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(href), 5000);
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : (zh ? '下载成片失败，请重试。' : 'Could not download video. Try again.'));
    } finally {
      setDownloading(false);
    }
  }

  async function approve() {
    if (saving) return;
    player.current?.pause();
    setSaving(true);
    setReviewError('');
    try {
      await execute(decisionKey, async () => {
      await creatorCommand(creatorBase(workspaceId, projectId) + '/library/actions', {
        action: 'review_conversation_video', versionId: video.versionId, decision: 'approved', note: '',
      }, crypto.randomUUID());
      await onReviewed();
      await onPrepareRelease?.(video.versionId);
      });
    } catch (cause) {
      setReviewError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function next(action: () => Promise<unknown>) {
    setSaving(true);
    setReviewError('');
    try { await execute(decisionKey, action); } catch (cause) { setReviewError((cause as Error).message); } finally { setSaving(false); }
  }

  async function submitRevoice(useDefault = false) {
    if (!onRevoice || saving || (!useDefault && !voiceIdInput.trim())) return;
    setSaving(true);
    setReviewError('');
    try {
      await onRevoice(useDefault ? undefined : voiceIdInput.trim(), useDefault ? undefined : (voiceNameInput.trim() || undefined));
      setRevoiceOpen(false);
      setVoiceIdInput('');
      setVoiceNameInput('');
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : (zh ? '重新配音失败，请重试。' : 'Could not regenerate voice. Try again.'));
    } finally {
      setSaving(false);
    }
  }

  const approved = video.review?.decision === 'approved';
  const changes = video.review?.decision === 'changes_requested';
  const rawTitle = video.filename.replace(/\.mp4$/i, '');
  const displayTitle = approved && rawTitle === '成片待审' ? (zh ? '成片已通过' : 'Approved video') : rawTitle;
  return <section id="conversation-current-video" tabIndex={-1} className="cw-conversation-video" aria-label={zh ? '对话中的视频' : 'Video in conversation'}>
    <header>
      <span className="cw-library-file-icon"><Film size={17} aria-hidden="true"/></span>
      <div><strong title={displayTitle}>{displayTitle}</strong><small>{approved
        ? (zh ? '已通过审核' : 'Approved')
        : changes ? (zh ? '已记录修改意见' : 'Changes requested')
        : video.finalCandidate ? (zh ? '自动验收通过，待你审阅' : 'Auto-checked, awaiting your review')
        : (zh ? '样片待审阅' : 'Preview awaiting review')}</small></div>
      <div className="ms-row-actions">
        {onRevoice && (
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setRevoiceOpen((open) => !open)}>
            <Mic size={15} aria-hidden="true"/>{zh ? '重新配音' : 'Re-voice'}
          </Button>
        )}
        <Button size="sm" variant="secondary" isLoading={downloading} onClick={() => void downloadVideo()}>
          <Download size={15} aria-hidden="true"/>{zh ? '下载成片' : 'Download'}
        </Button>
        {url ? <Button size="sm" variant="ghost" onClick={() => setUrl('')}>{zh ? '收起视频' : 'Hide video'}</Button>
          : <Button size="sm" variant="secondary" isLoading={loading} onClick={() => void play()}>
            <Play size={15} aria-hidden="true"/>{failed ? (zh ? '重试播放' : 'Retry playback') : (zh ? '播放视频' : 'Play video')}
          </Button>}
      </div>
    </header>
    {revoiceOpen && onRevoice && (
      <div className="cw-release-kit__copy">
        <div className="cw-release-kit__copy-header">
          <strong>{zh ? '重新配音并重合成片' : 'Regenerate voice and re-render'}</strong>
          <small className="cw-release-kit__spec-hint">{zh ? '保留已确认口播与样式，不修改工作区全局默认音色' : 'Keeps approved script and style without changing workspace defaults'}</small>
        </div>
        <div className="ms-row-actions">
          <Button
            size="sm"
            variant="primary"
            isLoading={saving}
            disabled={saving}
            onClick={() => void submitRevoice(true)}
          >
            {zh ? '用当前默认设置重新配音' : 'Use current default voice & model'}
          </Button>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setRevoiceOpen(false)}>
            {zh ? '取消' : 'Cancel'}
          </Button>
        </div>
        <label className="ms-field">
          <span className="ms-field__label">{zh ? '或仅本期指定 ElevenLabs Voice ID（可选）' : 'Or override ElevenLabs Voice ID for this video only'}</span>
          <input
            className="ms-input"
            placeholder={zh ? '粘贴音色 ID，例如 hFamrilbAE6WDMtWgKvu' : 'Paste Voice ID, e.g. hFamrilbAE6WDMtWgKvu'}
            value={voiceIdInput}
            onChange={(event) => setVoiceIdInput(event.target.value)}
          />
        </label>
        {voiceIdInput.trim() && (
          <>
            <label className="ms-field">
              <span className="ms-field__label">{zh ? '音色备注名（可选）' : 'Voice label (optional)'}</span>
              <input
                className="ms-input"
                placeholder={zh ? '例如：沉稳男声 / 活力女声' : 'e.g. Warm narrator'}
                value={voiceNameInput}
                onChange={(event) => setVoiceNameInput(event.target.value)}
              />
            </label>
            <div className="ms-row-actions">
              <Button
                size="sm"
                variant="secondary"
                isLoading={saving}
                disabled={!voiceIdInput.trim() || saving}
                onClick={() => void submitRevoice(false)}
              >
                {zh ? '用指定音色重合成片' : 'Apply custom voice and re-render'}
              </Button>
            </div>
          </>
        )}
      </div>
    )}
    {url && <video ref={player} controls autoPlay playsInline src={url} aria-label={video.filename}
      onLoadedMetadata={() => {
        if (pendingSeek.current !== null && player.current) {
          player.current.currentTime = pendingSeek.current;
          player.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
          pendingSeek.current = null;
        }
      }}
      onError={() => { setUrl(''); setFailed(true); }}/>}
    {failed && <p className="ms-inline-error" role="alert">{zh ? '视频加载失败，可以重试。' : 'Could not play the video. Try again.'}</p>}
    <footer>
      <p>{approved ? (releasePrepared ? (zh ? '发布包和任务已准备，等待发布前确认。' : 'Package and tasks prepared; awaiting release checks.')
        : onPrepareRelease ? (zh ? '下一步校验成片并生成待审包。' : 'Next: validate the final and prepare a review package.')
        : (zh ? '可以用已审口播生成配音，或将此版本设为成片候选。' : 'Generate narration from the approved script, or use this version as a final candidate.'))
        : changes ? (zh ? '下一步是按意见修改样片。' : 'Next: revise the preview using the saved feedback.')
        : (zh ? '看完确认节奏和画面，或留下要改的地方。' : 'Watch the preview, then approve it or request changes.')}</p>
      <ComposerDecisionActions decisionKey={decisionKey}><div className="ms-row-actions">
        <Button size="sm" variant="ghost" disabled={saving} onClick={() => {
          player.current?.pause();
          onRequestChanges();
        }}>{zh ? '提出修改' : 'Request changes'}</Button>
        {!approved && <Button size="sm" variant="primary" isLoading={saving} onClick={() => void approve()}>
          {onPrepareRelease ? (zh ? '通过视频并生成发布包和任务' : 'Approve video and prepare release') : (zh ? '通过样片' : 'Approve preview')}
        </Button>}
        {approved && !releasePrepared && onPrepareRelease && <Button size="sm" isLoading={saving}
          onClick={() => void next(() => onPrepareRelease(video.versionId))}>{zh ? '校验并生成待审包' : 'Validate and prepare review package'}</Button>}
        {approved && onPrepareRelease && reviewError.includes('明确生成仅供本地检查的测试包') && <Button size="sm" variant="secondary"
          disabled={saving} onClick={() => void next(() => onPrepareRelease(video.versionId, true))}>{zh ? '生成仅供本地检查的测试包' : 'Prepare local test package'}</Button>}
        {approved && !onPrepareRelease && <Button size="sm" variant="secondary" disabled={saving} onClick={() => void next(async () => {
          await creatorCommand(creatorBase(workspaceId, projectId) + '/library/actions',
            { action: 'promote_final', versionId: video.versionId, showInConversation: true }, crypto.randomUUID());
          await onReviewed();
        })}>{zh ? '设为成片候选' : 'Use as final candidate'}</Button>}
        {approved && onNarrate && <Button size="sm" disabled={saving} onClick={() => void next(onNarrate)}>
          {zh ? '用已审口播生成完整配音' : 'Narrate the approved script'}</Button>}
        {releasePrepared && <Link className="ms-button ms-button--secondary ms-button--sm" href={`/publishing?workId=${encodeURIComponent(projectId)}`}><span>{zh ? '查看待审包' : 'Open review package'}</span></Link>}
      </div></ComposerDecisionActions>
    </footer>
    {reviewError && <p className="ms-inline-error" role="alert">{reviewError}</p>}
  </section>;
}
