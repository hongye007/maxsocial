'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { BeatVisualSlot, DraftReview, PresentationMode, ProductionRoute, VideoGenre } from '@maxsocial/shared';
import { presentationModeLabels } from '@maxsocial/shared';

import { Badge, Button } from '../../ui/primitives';

export type DirectedVideoDraft = {
  voiceMode?: 'narrated' | 'none';
  narration: string[];
  visual: string[];
  direction?: { genre: VideoGenre; audience: string; promise: string; targetSeconds?: number; basis: string; takeaway?: string; throughline?: 'thesis' | 'frame'; hookPayoff?: number[]; presentationMode?: PresentationMode };
  beats?: Array<{ role: string; narration: string; visual: string; evidence?: string; visualSlot?: BeatVisualSlot }>;
  items?: Array<{ name: string; identity: string; who: string; moment: string; outcome: string; proof?: string; source?: string; beats: number[] }>;
  notes?: { unverified: string[]; claimsToConfirm: string[]; materialGaps: string[] };
  productionRoute?: ProductionRoute;
};

export type DraftStyleSummary = {
  name: string;
  description?: string;
  reason?: string;
  version?: string;
  previewUrl?: string;
};

const genreLabel: Record<VideoGenre, [string, string]> = {
  promo: ['宣传', 'Promo'], tutorial: ['教程', 'Tutorial'], review: ['测评', 'Review'], roundup: ['盘点', 'Roundup'], explainer: ['解读', 'Explainer'], story: ['叙事', 'Story'], opinion: ['观点', 'Opinion']
};
const roleLabel: Record<string, [string, string]> = {
  hook: ['钩子', 'Hook'], empathy: ['共鸣', 'Empathy'], claim: ['主张', 'Claim'], turn: ['转折', 'Turn'], proof: ['证明', 'Proof'], payoff: ['结果', 'Payoff'], cta: ['收尾', 'Close'],
  step: ['步骤', 'Step'], verdict: ['结论', 'Verdict'], item: ['条目', 'Item'], context: ['背景', 'Context']
};
const routeLabel: Record<ProductionRoute['kind'], [string, string]> = {
  skill: ['制作 Skill', 'Production Skill'], template: ['模板', 'Template'], 'capture-motion': ['截图动效', 'Capture motion'],
  'text-motion': ['文字动效', 'Text motion'], carousel: ['图文轮播', 'Carousel'], 'shooting-list': ['拍摄清单', 'Shooting list']
};

const criticLabel = { information: ['信息量', 'Information'], clarity: ['清晰', 'Clarity'], rhythm: ['节奏', 'Rhythm'], listenability: ['听感', 'Listenability'], ending: ['收尾', 'Ending'] } as const;

/** Scannable draft view: compact header pills + narration/shots first, secondary strategy/style/QA folded cleanly. */
export function VideoDraftDirection({
  draft,
  review,
  feedbackFocus,
  styleSummary,
  reusableAssets,
  zh
}: {
  draft: DirectedVideoDraft;
  review?: DraftReview;
  feedbackFocus?: string[];
  styleSummary?: DraftStyleSummary;
  reusableAssets?: Array<{ versionId: string; name: string; reason: string }>;
  zh: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const t = (pair: readonly [string, string]) => (zh ? pair[0] : pair[1]);
  const notes = draft.notes;
  const noteGroups = notes ? ([
    [zh ? '未核实' : 'Unverified', notes.unverified],
    [zh ? '需审核确认的官方说法' : 'Official claims to confirm', notes.claimsToConfirm],
    [zh ? '缺少的画面' : 'Missing footage', notes.materialGaps]
  ] as const).filter(([, items]) => items.length) : [];
  const findings = review?.issues ?? [];
  const errorIssues = findings.filter(issue => issue.severity === 'error');
  const errors = errorIssues.length;
  const criticErrors = review?.critic?.status === 'failed' ? review.critic.issues : [];
  const topQaMessages = [...errorIssues.map(i => i.message), ...criticErrors];
  const qaAttention = Boolean(review?.blocked || errors > 0 || review?.critic?.status === 'failed');
  const issuesByBeat = new Map<number, typeof findings>();
  for (const issue of findings) {
    if (typeof issue.beat === 'number') {
      const list = issuesByBeat.get(issue.beat) ?? [];
      list.push(issue);
      issuesByBeat.set(issue.beat, list);
    }
  }

  const durationText = draft.direction?.targetSeconds
    ? (zh ? `${draft.direction.targetSeconds} 秒` : `${draft.direction.targetSeconds}s`)
    : review
      ? (zh ? `约 ${Math.round(review.estimatedSeconds)} 秒` : `~${Math.round(review.estimatedSeconds)}s`)
      : '';
  const leadLine = draft.direction?.takeaway || draft.direction?.promise || '';
  const hasStrategyOrStyle = Boolean(draft.direction || styleSummary || draft.productionRoute || reusableAssets?.length);
  const hasReviewOrNotes = Boolean(review?.critic || review?.blocked || findings.length || noteGroups.length || feedbackFocus?.length);
  const fullNarrationLines = (draft.beats?.length
    ? draft.beats.map(beat => beat.narration.trim())
    : (draft.narration ?? []).map(line => line.trim())
  ).filter(Boolean);
  const fullNarrationText = fullNarrationLines.join('\n');

  async function copyFullScript() {
    if (!fullNarrationText) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullNarrationText);
      } else {
        throw new Error('clipboard_unavailable');
      }
    } catch {
      if (typeof document !== 'undefined') {
        const textarea = document.createElement('textarea');
        textarea.value = fullNarrationText;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return <div className="cw-draft-direction">
    {(draft.direction || styleSummary || review?.critic) && (
      <div className="cw-draft-meta-bar">
        <div className="cw-draft-meta-pills">
          {draft.direction && <Badge tone="neutral">{t(genreLabel[draft.direction.genre])}</Badge>}
          {draft.direction?.presentationMode && (
            <Badge tone="info">
              {zh ? presentationModeLabels[draft.direction.presentationMode].zh : presentationModeLabels[draft.direction.presentationMode].en}
            </Badge>
          )}
          {durationText && <Badge tone="neutral">{durationText}</Badge>}
          {styleSummary?.name && <Badge tone="neutral">{zh ? `风格 · ${styleSummary.name}` : `Style · ${styleSummary.name}`}</Badge>}
          {review?.critic && (
            <Badge tone={review.critic.status === 'passed' ? 'info' : 'warning'}>
              {review.critic.status === 'passed'
                ? (zh ? '评审通过' : 'QA passed')
                : review.critic.status === 'failed'
                  ? (zh ? '评审未通过' : 'QA failed')
                  : (zh ? '未评审' : 'Not reviewed')}
            </Badge>
          )}
          {errors > 0 && <Badge tone="warning">{zh ? `${errors} 处需改` : `${errors} to fix`}</Badge>}
        </div>
        {leadLine && <p className="cw-draft-takeaway">{leadLine}</p>}
      </div>
    )}

    {(review?.blocked || topQaMessages.length > 0) && <div className="cw-draft-direction__alert" role="alert">
      <div className="cw-draft-direction__alert-head">
        <Badge tone="warning">{zh ? '质检提醒' : 'QA notice'}</Badge>
        <span>
          {zh
            ? '检测到以下可优化项（你可以继续修改，也可以直接确认通过）：'
            : 'QA flagged the following items (you can revise or approve as-is):'}
        </span>
      </div>
      {topQaMessages.length > 0 ? (
        <ul className="cw-draft-direction__alert-list">
          {topQaMessages.map((msg, idx) => <li key={idx}>{msg}</li>)}
        </ul>
      ) : null}
    </div>}

    {fullNarrationLines.length > 0 && <section className="cw-draft-section cw-draft-script" aria-label={zh ? '口播全文' : 'Full narration script'}>
      <header className="cw-draft-section__head">
        <strong>{draft.voiceMode === 'none' ? (zh ? '画面文案全文（无口播）' : 'On-screen copy (no voiceover)') : (zh ? '口播全文' : 'Full spoken script')}</strong>
        <div className="cw-draft-script__tools">
          <small>
            {zh
              ? `${fullNarrationLines.length} 句${review?.spokenChars ? ` · ${review.spokenChars} 字` : ''}${durationText ? ` · ${durationText}` : ''}`
              : `${fullNarrationLines.length} lines${review?.spokenChars ? ` · ${review.spokenChars} chars` : ''}${durationText ? ` · ${durationText}` : ''}`}
          </small>
          <Button type="button" size="sm" variant="ghost" onClick={() => void copyFullScript()}>
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copied ? (zh ? '已复制' : 'Copied') : (zh ? '复制口播' : 'Copy')}</span>
          </Button>
        </div>
      </header>
      <div className="cw-draft-script__body">
        {fullNarrationLines.map((line, index) => {
          const beatIssues = issuesByBeat.get(index) ?? [];
          const hasError = beatIssues.some(i => i.severity === 'error');
          return (
            <div key={index} className={`cw-draft-script__para${beatIssues.length ? (hasError ? ' is-error' : ' is-warning') : ''}`}>
              <p>{line}</p>
              {beatIssues.length > 0 ? (
                <div className="cw-draft-script__para-issues">
                  {beatIssues.map((issue, issueIdx) => (
                    <span key={issueIdx} data-severity={issue.severity}>{issue.message}</span>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>}

    {draft.beats?.length ? <details className="cw-draft-disclosure" open={draft.voiceMode === 'none' || undefined}>
      <summary>
        {draft.voiceMode === 'none'
          ? (zh ? `分镜与画面说明 · ${draft.beats.length} 拍` : `Shots & visuals · ${draft.beats.length} beats`)
          : (zh ? `分镜与画面说明 · ${draft.beats.length} 拍` : `Beat-by-beat shots & visuals · ${draft.beats.length} beats`)}
      </summary>
      <div className="cw-draft-disclosure__body">
        <ol className="cw-draft-direction__beats">
          {draft.beats.map((beat, index) => <li key={index}>
            <Badge tone="neutral">{t(roleLabel[beat.role] ?? [beat.role, beat.role])}</Badge>
            <p>{beat.narration}</p>
            <p className="cw-draft-direction__visual">{beat.visual}{beat.evidence && <small> · {beat.evidence}</small>}</p>
          </li>)}
        </ol>
      </div>
    </details> : null}

    {draft.items?.length ? <details className="cw-draft-disclosure">
      <summary>{zh ? `条目卡 · ${draft.items.length}` : `Item cards · ${draft.items.length}`}</summary>
      <ol className="cw-draft-direction__beats">
        {draft.items.map((item, index) => <li key={index}>
          <Badge tone={item.proof ? 'neutral' : 'warning'}>{item.identity}</Badge>
          <p><strong>{item.name}</strong> · {item.who} · {item.moment}</p>
          <p className="cw-draft-direction__visual">{item.outcome}{item.proof ? <small> · {item.proof}</small> : <small> · {zh ? '缺少证据' : 'No proof'}</small>}</p>
        </li>)}
      </ol>
    </details> : null}

    {hasStrategyOrStyle && <details className="cw-draft-disclosure">
      <summary>{zh ? '创作假设与画面风格' : 'Creative assumptions & visual style'}</summary>
      <div className="cw-draft-disclosure__body">
        {draft.direction && <dl className="cw-draft-direction__assumptions" aria-label={zh ? '可修改的创作假设' : 'Editable assumptions'}>
          <div><dt>{zh ? '受众' : 'Audience'}</dt><dd>{draft.direction.audience}</dd></div>
          <div><dt>{zh ? '承诺' : 'Promise'}</dt><dd>{draft.direction.promise}</dd></div>
          {draft.direction.takeaway && <div><dt>{zh ? '观众记住' : 'Takeaway'}</dt><dd>{draft.direction.takeaway}
            {draft.direction.throughline && <small>{draft.direction.throughline === 'thesis' ? (zh ? '主张串联' : 'Thesis') : (zh ? '中性框架' : 'Neutral frame')}</small>}</dd></div>}
          <div><dt>{draft.direction.targetSeconds ? (zh ? '目标时长' : 'Target') : (zh ? '预计时长' : 'Estimated')}</dt><dd>{draft.direction.targetSeconds
            ? (zh ? `${draft.direction.targetSeconds} 秒` : `${draft.direction.targetSeconds}s`)
            : review ? (zh ? `约 ${Math.round(review.estimatedSeconds)} 秒（按内容）` : `~${Math.round(review.estimatedSeconds)}s (from content)`) : (zh ? '按内容' : 'From content')}<small>{draft.direction.basis}</small></dd></div>
        </dl>}
        {styleSummary && <div className="cw-draft-style-block">
          <strong>{zh ? '画面风格' : 'Visual style'} · {styleSummary.name}</strong>
          {styleSummary.description && <p>{styleSummary.description}</p>}
          {(styleSummary.reason || styleSummary.version) && (
            <small>{[styleSummary.reason, styleSummary.version].filter(Boolean).join(' · ')}</small>
          )}
          {styleSummary.previewUrl && <video className="cw-style-reference-preview" controls playsInline preload="metadata" src={styleSummary.previewUrl} aria-label={zh ? '所选 Skill 的上游样式参考' : 'Upstream style reference'} />}
        </div>}
        {reusableAssets && reusableAssets.length > 0 && <div className="cw-draft-style-block">
          <strong>{zh ? '已选视觉资产' : 'Selected reusable assets'}</strong>
          {reusableAssets.map(asset => <p key={asset.versionId}>{asset.name} · {asset.reason}<small> {asset.versionId}</small></p>)}
        </div>}
        {draft.productionRoute && <p className="cw-draft-direction__route">
          <Badge tone={draft.productionRoute.missing ? 'warning' : 'info'}>{t(routeLabel[draft.productionRoute.kind])}</Badge>
          <span>{draft.productionRoute.reason}{draft.productionRoute.missing && <> {draft.productionRoute.missing}</>}</span>
        </p>}
      </div>
    </details>}

    {hasReviewOrNotes && <details className="cw-draft-disclosure" open={qaAttention || undefined}>
      <summary>
        {zh ? '评审与审核备注' : 'QA review & notes'}
        {review?.spokenChars ? (zh ? ` · 约 ${review.spokenChars} 字 / ${review.estimatedSeconds} 秒` : ` · ${review.spokenChars} chars / ${review.estimatedSeconds}s`) : ''}
      </summary>
      <div className="cw-draft-disclosure__body">
        {review?.critic && <p className="cw-draft-direction__route">
          <Badge tone={review.critic.status === 'passed' ? 'info' : 'warning'}>{review.critic.status === 'passed' ? (zh ? '评审通过' : 'Critic passed')
            : review.critic.status === 'failed' ? (zh ? '评审未通过' : 'Critic failed') : (zh ? '未评审' : 'Not reviewed')}</Badge>
          <span>
            {review.critic.restatement && <>{zh ? '评审复述：' : 'Restated: '}{review.critic.restatement} </>}
            {review.critic.scores && Object.entries(review.critic.scores).map(([key, value]) => `${t(criticLabel[key as keyof typeof criticLabel] ?? [key, key])} ${value}`).join(' · ')}
            {review.rounds ? <> {zh ? `（精修 ${review.rounds} 轮）` : ` (${review.rounds} rewrite rounds)`}</> : null}
            {review.polished ? <> {zh ? '（已按评审意见润色）' : ' (polished with critic notes)'}</> : null}
          </span>
        </p>}
        {feedbackFocus?.length ? <p className="cw-draft-direction__route">
          <Badge tone="neutral">{zh ? '已参考审阅偏好' : 'Review preferences applied'}</Badge>
          <span>{feedbackFocus.join(zh ? '、' : ', ')}</span>
        </p> : null}
        {review?.critic?.status === 'failed' && review.critic.issues.length > 0 && <ul className="cw-draft-direction__checks">
          {review.critic.issues.map((issue, index) => <li key={index} data-severity="error">{issue}</li>)}
        </ul>}
        {findings.length > 0 && <ul className="cw-draft-direction__checks">
          {findings.map((issue, index) => <li key={index} data-severity={issue.severity}>{issue.message}</li>)}
        </ul>}
        {noteGroups.map(([label, items]) => <div key={label} className="cw-draft-direction__notes">
          <strong>{label}</strong>
          <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>)}
      </div>
    </details>}
  </div>;
}
