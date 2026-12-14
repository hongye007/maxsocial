'use client';

import { Headphones, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button } from '../../ui/primitives';
import { ComposerDecisionActions, useComposerDecision } from '../../ui/patterns/composer-decision';
import { creatorBase, creatorCommand, fetchProjectFile } from './creator-api';

export type VoicePreview = {
  fileId: string; versionId: string; referenceId: string; filename: string;
  sampleFilename: string; voiceName: string; model: string;
  sourceKind?: 'approved_narration' | 'sample_srt';
  importKind?: 'narration_preview' | 'narration_full';
  voiceSettings: { stability: number; similarity_boost: number };
  reviewStatus?: 'pending' | 'approved' | 'changes_requested' | 'superseded';
  canApprove?: boolean;
};

export function ConversationVoicePreview({ preview, workspaceId, projectId, zh, disabled, onApproved, onRequestChanges, onGenerateVideo, alignmentBusy }: {
  preview: VoicePreview; workspaceId: string; projectId: string; zh: boolean; disabled: boolean; onApproved: () => Promise<void>; onRequestChanges: () => void;
  onGenerateVideo?: (versionId: string) => Promise<void>; alignmentBusy?: boolean;
}) {
  const [url, setUrl] = useState('');
  const { execute } = useComposerDecision();
  const decisionKey = `voice:${preview.versionId}`;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const request = useRef<AbortController | null>(null);
  const full = preview.importKind === 'narration_full';
  const label = full ? (zh ? '完整配音' : 'Full narration') : (zh ? '开场配音试听' : 'Opening narration preview');
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  async function play() {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const blob = await fetchProjectFile(workspaceId, preview, controller.signal);
      if (!controller.signal.aborted) setUrl(URL.createObjectURL(blob));
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function approve() {
    if (disabled || reviewBusy || !preview.canApprove) return;
    setReviewBusy(true); setReviewError('');
    try {
      await execute(decisionKey, async () => {
      await creatorCommand(creatorBase(workspaceId, projectId) + `/voice-previews/${preview.versionId}/approve`,
        { confirmation: 'APPROVE_VOICE_PREVIEW' }, crypto.randomUUID());
      await onApproved();
      if (full) await onGenerateVideo?.(preview.versionId);
      });
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : String(cause));
      await onApproved().catch(() => undefined);
    }
    finally { setReviewBusy(false); }
  }

  return <section id={'conversation-voice-' + preview.versionId} tabIndex={-1} className="cw-conversation-video" aria-label={full ? label : (zh ? '配音试听' : 'Voice preview')}>
    <header>
      <span className="cw-library-file-icon"><Headphones size={19} aria-hidden="true" /></span>
      <div><strong>{label}</strong>
        <small>{preview.voiceName} · ElevenLabs {preview.model}</small></div>
      {!url && <Button size="sm" variant="primary" isLoading={busy} onClick={() => void play()}>
        <Play size={15} aria-hidden="true" />{failed ? (zh ? '重试' : 'Retry') : full ? (zh ? '播放配音' : 'Play narration') : (zh ? '播放试听' : 'Play preview')}
      </Button>}
    </header>
    {url && <audio src={url} controls autoPlay aria-label={preview.filename} onError={() => { setUrl(''); setFailed(true); }} />}
    <footer><p>{preview.sampleFilename} · {preview.sourceKind === 'approved_narration' ? (zh ? '已审口播' : 'Approved script') : (zh ? '样片 SRT' : 'Sample SRT')} · {zh ? '稳定度' : 'Stability'} {preview.voiceSettings.stability} · {zh ? '相似度' : 'Similarity'} {preview.voiceSettings.similarity_boost}</p>
      <ComposerDecisionActions decisionKey={decisionKey}><div className="ms-row-actions">
        {preview.canApprove && <Button size="sm" variant="ghost" disabled={disabled || reviewBusy} onClick={onRequestChanges}>{zh ? '提出修改' : 'Request changes'}</Button>}
        {preview.reviewStatus === 'approved' && <Badge tone="success">{zh ? '已通过' : 'Approved'}</Badge>}
        {full && preview.reviewStatus === 'approved' && onGenerateVideo && <Button size="sm" variant="primary" disabled={disabled || alignmentBusy}
          onClick={() => { setReviewError(''); void execute(decisionKey, () => onGenerateVideo(preview.versionId)).catch(cause => setReviewError((cause as Error).message)); }}>
          {alignmentBusy ? (zh ? '正在生成新版视频' : 'Generating video') : (zh ? '生成新版视频' : 'Generate revised video')}
        </Button>}
        {preview.reviewStatus === 'changes_requested' && <Badge tone="warning">{zh ? '待修改' : 'Changes requested'}</Badge>}
        {preview.reviewStatus === 'superseded' && <Badge>{zh ? '历史版本' : 'Previous version'}</Badge>}
        {preview.reviewStatus !== 'approved' && <Button size="sm" variant="primary" disabled={disabled || !preview.canApprove} isLoading={reviewBusy} onClick={() => void approve()}>{full && onGenerateVideo ? (zh ? '通过并生成新版视频' : 'Approve and generate video') : (zh ? '通过' : 'Approve')}</Button>}
      </div></ComposerDecisionActions>
    </footer>
    {preview.canApprove && <p className="cw-conversation-caption">{zh ? '需要调整时，点击「提出修改」后发送意见；只有这类修改反馈会停用本版确认。' : 'To request edits, choose Request changes and send your feedback. Only this feedback disables approval for this version.'}</p>}
    {reviewError && <p className="ms-inline-error" role="alert">{reviewError}</p>}
    {failed && <p role="alert" className="ms-inline-error">{zh ? '试听加载失败。' : 'Could not load the preview.'}</p>}
  </section>;
}
