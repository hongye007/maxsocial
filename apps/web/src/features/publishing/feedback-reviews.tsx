'use client';

import Link from 'next/link';
import { ClipboardCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  confirmContentPlan, createFeedbackProposal, getFeedbackCandidates, listFeedbackReviews, saveFeedbackReview,
  type FeedbackAction, type FeedbackCandidateRecord, type FeedbackCandidatesRecord, type FeedbackEvidence, type FeedbackReviewRecord
} from '../../lib/api/client';
import { Badge, Button, EmptyState } from '../../ui/primitives';
import { actionLabel, actionMeaning, actionTone, feedbackActions, percent, platformName } from './review-labels';

type Decision = { action: FeedbackAction; rationale: string; edited: boolean };
type Mode = { kind: 'list' } | { kind: 'compose'; parentId?: string } | { kind: 'detail'; reviewId: string };
const windows = [7, 14, 30, 90] as const;
/** Without a metric for every target platform there is no evidence to act on: only Hold is allowed. */
const incomplete = (evidence: FeedbackEvidence) => evidence.requiredJobs === 0 || evidence.measuredJobs < evidence.requiredJobs;

function intentKey(ref: { current: { signature: string; key: string } | null }, input: unknown) {
  const signature = JSON.stringify(input);
  if (ref.current?.signature !== signature) ref.current = { signature, key: crypto.randomUUID() };
  return ref.current.key;
}
const errorText = (caught: unknown, fallback: string) => caught instanceof Error ? caught.message : fallback;

/** Rule-based draft, clearly marked as editable. It restates the evidence; it does not claim causality. */
function draftRationale(evidence: FeedbackEvidence, action: FeedbackAction, zh: boolean) {
  const basis = evidence.action === 'hold'
    ? (zh ? `指标覆盖 ${evidence.measuredJobs}/${evidence.requiredJobs}，依据不足` : `Metric coverage ${evidence.measuredJobs}/${evidence.requiredJobs}; insufficient evidence`)
    : (zh ? `窗口内互动率 ${percent(evidence.engagementRate)}，规则建议「${actionLabel(evidence.action, zh)}」` : `Engagement rate ${percent(evidence.engagementRate)} in window; rule suggests ${actionLabel(evidence.action, zh)}`);
  return `${basis}。${actionMeaning(action, zh)}。`;
}

export function FeedbackReviews({ workspaceId, zh, preselect, composeNonce, onChanged }: {
  workspaceId: string; zh: boolean; preselect: string[]; composeNonce: number; onChanged: () => void;
}) {
  const text = (cn: string, en: string) => zh ? cn : en;
  const [reviews, setReviews] = useState<FeedbackReviewRecord[]>();
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    listFeedbackReviews(workspaceId).then((items) => { if (active) { setReviews(items); setError(''); } })
      .catch((caught) => { if (active) setError(errorText(caught, text('无法加载复盘记录', 'Unable to load reviews'))); });
    return () => { active = false; };
  }, [workspaceId, refresh]);
  useEffect(() => { if (composeNonce) setMode({ kind: 'compose' }); }, [composeNonce]);
  const reload = useCallback(() => { setRefresh((value) => value + 1); onChanged(); }, [onChanged]);

  if (mode.kind === 'compose') return <ReviewComposer workspaceId={workspaceId} zh={zh} preselect={preselect} parent={reviews?.find((item) => item.id === mode.parentId)}
    onCancel={() => setMode({ kind: 'list' })} onSaved={(review) => { setReviews((items) => [review, ...(items ?? []).filter((item) => item.id !== review.id)]); setMode({ kind: 'detail', reviewId: review.id }); reload(); }} />;
  const detail = mode.kind === 'detail' ? reviews?.find((item) => item.id === mode.reviewId) : undefined;
  if (detail) return <ReviewDetail workspaceId={workspaceId} zh={zh} review={detail} onBack={() => setMode({ kind: 'list' })}
    onRevise={() => setMode({ kind: 'compose', parentId: detail.id })} onChanged={reload} />;

  return <section className="cw-analytics-section">
    <header className="cw-analytics-section__heading"><div><h2>{text('复盘记录', 'Reviews')}</h2>
      <p>{text('复盘保存后不可修改；改判请基于原复盘新建修订。生成的提案要在这里确认后才会创建作品。', 'Saved reviews are immutable; revise by creating a new review from one. Proposals create works only after you confirm them here.')}</p></div>
      <Button size="sm" variant="primary" onClick={() => setMode({ kind: 'compose' })}>{text('新建复盘', 'New review')}</Button></header>
    {error && <p role="alert">{error}</p>}
    {!reviews && !error && <p role="status">{text('正在加载…', 'Loading…')}</p>}
    {reviews && !reviews.length && <div className="cw-analytics-empty"><ClipboardCheck aria-hidden="true" /><EmptyState title={text('还没有复盘', 'No reviews yet')}
      description={text('当作品的所有目标平台都已发布并录入指标后，就可以新建复盘，决定下一轮做什么。', 'Once every target platform of a work is published and measured, start a review to decide what to make next.')} /></div>}
    {reviews?.map((review) => <article className="cw-review-card" key={review.id}>
      <header><div><strong>{review.note.split('\n')[0].slice(0, 80)}</strong>
        <small>{new Date(review.capturedAt).toLocaleString(zh ? 'zh-CN' : 'en-US')} · {review.decisions.length} {text('个作品', 'works')} · {review.policyVersion}{review.parentReviewId ? text(' · 修订', ' · revision') : ''}</small></div>
        <Button size="sm" variant="ghost" onClick={() => setMode({ kind: 'detail', reviewId: review.id })}>{text('查看', 'Open')}</Button></header>
      <ul className="cw-review-card__decisions">{review.decisions.map((decision) => <li key={decision.id}>
        <span>{decision.evidence.title}</span>
        <span><Badge tone={actionTone(decision.action)}>{actionLabel(decision.action, zh)}</Badge>{decision.action !== decision.recommendedAction && <Badge tone="warning">{text('人工覆写', 'Override')}</Badge>}</span>
      </li>)}</ul>
    </article>)}
  </section>;
}

function ReviewComposer({ workspaceId, zh, preselect, parent, onCancel, onSaved }: {
  workspaceId: string; zh: boolean; preselect: string[]; parent?: FeedbackReviewRecord; onCancel: () => void; onSaved: (review: FeedbackReviewRecord) => void;
}) {
  const text = (cn: string, en: string) => zh ? cn : en;
  const [days, setDays] = useState<typeof windows[number]>(7);
  const [data, setData] = useState<FeedbackCandidatesRecord>();
  const [selected, setSelected] = useState<string[]>([]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const intent = useRef<{ signature: string; key: string } | null>(null);
  useEffect(() => {
    let active = true;
    const end = new Date(); const start = new Date(end.getTime() - days * 86400000);
    getFeedbackCandidates(workspaceId, start.toISOString(), end.toISOString()).then((result) => {
      if (!active) return;
      setData(result);
      const parentIds = parent?.decisions.map((item) => item.projectId) ?? [];
      const wanted = parentIds.length ? parentIds : preselect;
      const ids = result.candidates.map((item) => item.projectId);
      setSelected((wanted.length ? ids.filter((id) => wanted.includes(id)) : ids).slice(0, 20));
      setDecisions((current) => Object.fromEntries(result.candidates.map((item) => {
        const prior = current[item.projectId];
        const action = prior?.action ?? item.evidence.action;
        return [item.projectId, prior?.edited ? prior : { action, rationale: draftRationale(item.evidence, action, zh), edited: false }];
      })));
      setError('');
    }).catch((caught) => { if (active) setError(errorText(caught, text('无法加载复盘依据', 'Unable to load evidence'))); });
    return () => { active = false; };
  }, [workspaceId, days, reloadNonce]);

  const chosen = data?.candidates.filter((item) => selected.includes(item.projectId)) ?? [];
  const canManage = Boolean(data?.canManage);
  function setAction(item: FeedbackCandidateRecord, action: FeedbackAction) {
    setDecisions((current) => { const prior = current[item.projectId]; return { ...current, [item.projectId]: prior.edited ? { ...prior, action } : { action, rationale: draftRationale(item.evidence, action, zh), edited: false } }; });
  }
  function draftConclusion() {
    const groups = feedbackActions.map((action) => [action, chosen.filter((item) => decisions[item.projectId]?.action === action)] as const).filter(([, items]) => items.length);
    setNote(groups.map(([action, items]) => `${actionLabel(action, zh)}：${items.map((item) => item.evidence.title).join('、')}`).join('\n')
      + text('\n指标为已记录来源的观察信号，不代表因果结论。', '\nMetrics are recorded observations, not causal conclusions.'));
  }
  async function save() {
    if (!data || busy) return;
    if (!chosen.length) return setError(text('至少选择一个作品。', 'Select at least one work.'));
    const missing = chosen.find((item) => incomplete(item.evidence) && decisions[item.projectId].action !== 'hold');
    if (missing) return setError(text(`「${missing.evidence.title}」指标覆盖不足，只能选择暂缓。`, `“${missing.evidence.title}” lacks metric coverage and can only be held.`));
    const override = chosen.find((item) => decisions[item.projectId].action !== item.evidence.action && !decisions[item.projectId].edited);
    if (override) return setError(text(`「${override.evidence.title}」覆写了规则建议，请写明你的理由。`, `“${override.evidence.title}” overrides the rule; explain why.`));
    if (chosen.some((item) => !decisions[item.projectId].rationale.trim())) return setError(text('每个作品都需要理由。', 'Every work needs a rationale.'));
    if (!note.trim()) return setError(text('请填写整份复盘结论。', 'Write the review conclusion.'));
    const input = { windowStart: data.windowStart, windowEnd: data.windowEnd, note: note.trim(), ...(parent ? { parentReviewId: parent.id } : {}),
      decisions: chosen.map((item) => ({ projectId: item.projectId, evidenceDigest: item.evidenceDigest, action: decisions[item.projectId].action, rationale: decisions[item.projectId].rationale.trim() })) };
    setBusy(true); setError('');
    try { onSaved(await saveFeedbackReview(workspaceId, { ...input, requestKey: intentKey(intent, input) })); }
    catch (caught) {
      const message = errorText(caught, text('保存失败', 'Save failed'));
      if (/changed|refresh/i.test(message)) { setError(text('你查看后指标有了更新。已刷新依据，请核对新数值后再保存。', 'Metrics changed after you opened this. Evidence was refreshed; check the new values and save again.')); setReloadNonce((value) => value + 1); }
      else setError(message);
    } finally { setBusy(false); }
  }

  return <section className="cw-analytics-section cw-review-composer">
    <header className="cw-analytics-section__heading"><div><h2>{parent ? text('新建修订复盘', 'New revision') : text('新建复盘', 'New review')}</h2>
      <p>{text(`规则 ${data?.policyVersion ?? 'publish-feedback'}：只纳入所有目标平台都已成功发布的作品，每个平台取窗口内最新一次累计观察。保存后不可修改。`, `Rule ${data?.policyVersion ?? 'publish-feedback'}: only works published on every target platform; each platform uses its latest cumulative observation in the window. Saved reviews are immutable.`)}</p></div>
      <div className="cw-asset-toolbar__segments" role="group" aria-label={text('观察窗口', 'Observation window')}>
        {windows.map((value) => <button type="button" key={value} aria-pressed={days === value} onClick={() => setDays(value)}>{text(`近 ${value} 天`, `${value} days`)}</button>)}</div>
    </header>
    {!data && !error && <p role="status">{text('正在读取依据…', 'Loading evidence…')}</p>}
    {data && !canManage && <p className="cw-analytics-guidance">{text('你可以查看依据，但保存复盘需要所有者、管理员、编辑或运营角色。', 'You can view evidence, but saving a review requires an owner, admin, editor or operator role.')}</p>}
    {data && !data.candidates.length && <div className="cw-analytics-guidance"><strong>{text('这个窗口里没有可复盘的作品', 'No reviewable works in this window')}</strong>
      <p>{text('需要作品的所有目标平台都已发布，并且窗口内录入过指标。先去「待补数据」录入，或者放宽观察窗口。', 'Every target platform must be published and measured in the window. Record metrics first, or widen the window.')}</p></div>}
    {data?.candidates.map((item) => { const decision = decisions[item.projectId]; const on = selected.includes(item.projectId); const evidence = item.evidence;
      return <article className="cw-review-decision" key={item.projectId} data-selected={on || undefined} data-blocked={evidence.action === 'hold' || undefined}>
        <header>
          <label className="cw-review-decision__pick"><input type="checkbox" checked={on} disabled={!on && selected.length >= 20}
            onChange={(event) => setSelected((current) => event.target.checked ? [...current, item.projectId] : current.filter((id) => id !== item.projectId))} />
            <span><strong>{evidence.title}</strong><small>{evidence.sourceSeriesName ?? text('未归入系列', 'No series')} · {text(`覆盖 ${evidence.measuredJobs}/${evidence.requiredJobs}`, `Coverage ${evidence.measuredJobs}/${evidence.requiredJobs}`)}</small></span></label>
          <span className="cw-review-decision__rule">{text('规则建议', 'Rule')} <Badge tone={actionTone(evidence.action)}>{actionLabel(evidence.action, zh)}</Badge></span>
        </header>
        <ul className="cw-review-decision__evidence">{evidence.jobs.map((job) => <li key={job.id}>
          <strong>{platformName(job.platform ?? '', zh)}</strong>
          {job.metric ? <span>{text(`曝光 ${job.metric.impressions.toLocaleString()} · 互动 ${job.metric.engagements.toLocaleString()} · ${percent(job.metric.impressions ? job.metric.engagements / job.metric.impressions : null)}`, `${job.metric.impressions.toLocaleString()} impressions · ${job.metric.engagements.toLocaleString()} engagements · ${percent(job.metric.impressions ? job.metric.engagements / job.metric.impressions : null)}`)}
            <small>{text('观察于', 'Observed')} {new Date(job.metric.snapshotAt).toLocaleString(zh ? 'zh-CN' : 'en-US')} · {job.metric.source}</small></span>
            : <Badge tone="warning">{text('窗口内无指标', 'No metrics in window')}</Badge>}
        </li>)}</ul>
        {on && decision && <div className="cw-review-decision__form">
          <div className="cw-asset-toolbar__segments" role="radiogroup" aria-label={text('决定', 'Decision')}>
            {feedbackActions.map((action) => <button type="button" role="radio" key={action} aria-checked={decision.action === action} aria-pressed={decision.action === action}
              disabled={incomplete(evidence) && action !== 'hold'} onClick={() => setAction(item, action)}>{actionLabel(action, zh)}</button>)}</div>
          {incomplete(evidence) && <p className="cw-review-decision__hint">{text('还有平台没有指标，只能暂缓。先在「待补数据」录入，再新建复盘。', 'Some platforms have no metrics, so this can only be held. Record them under Due metrics first.')}</p>}
          <label className="ms-field"><span className="ms-field__label">{text('理由', 'Rationale')}
            {decision.action !== evidence.action && !decision.edited && <em className="cw-review-required"> {text('覆写规则建议，需要写明理由', 'Overrides the rule — explain why')}</em>}
            {!decision.edited && decision.action === evidence.action && <Badge tone="info">{text('自动草拟 · 可修改', 'Drafted · editable')}</Badge>}</span>
            <textarea className="ms-textarea" rows={2} maxLength={1200} value={decision.rationale}
              onChange={(event) => setDecisions((current) => ({ ...current, [item.projectId]: { ...decision, rationale: event.target.value, edited: true } }))} /></label>
        </div>}
      </article>; })}
    {data && data.candidates.length > 0 && <div className="cw-review-conclusion">
      <label className="ms-field"><span className="ms-field__label">{text('整份复盘结论', 'Review conclusion')}</span>
        <textarea className="ms-textarea" rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder={text('这一轮学到了什么，下一轮怎么做', 'What did this round teach, and what is next')} /></label>
      <Button size="sm" variant="ghost" onClick={draftConclusion}>{text('按决策生成草稿', 'Draft from decisions')}</Button>
    </div>}
    {error && <p className="ms-field__error" role="alert">{error}</p>}
    <footer className="cw-review-composer__footer">
      <Button variant="ghost" onClick={onCancel}>{text('取消', 'Cancel')}</Button>
      <span>{text(`已选 ${chosen.length} 个作品`, `${chosen.length} selected`)}</span>
      <Button variant="primary" disabled={!canManage || busy || !chosen.length} onClick={() => { void save(); }}>{busy ? text('正在保存…', 'Saving…') : text('保存复盘', 'Save review')}</Button>
    </footer>
  </section>;
}

function ReviewDetail({ workspaceId, zh, review, onBack, onRevise, onChanged }: {
  workspaceId: string; zh: boolean; review: FeedbackReviewRecord; onBack: () => void; onRevise: () => void; onChanged: () => void;
}) {
  const text = (cn: string, en: string) => zh ? cn : en;
  const proposed = new Set(review.plans.flatMap((plan) => plan.items.map((item) => String((item.metadata?.feedback as { decisionId?: string } | undefined)?.decisionId ?? ''))));
  const open = review.decisions.filter((decision) => decision.action !== 'hold' && !proposed.has(decision.id));
  const [kinds, setKinds] = useState<Record<string, 'topic' | 'series' | 'none'>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const intent = useRef<{ signature: string; key: string } | null>(null);
  async function run(operation: () => Promise<unknown>, done: string) {
    if (busy) return; setBusy(true); setError(''); setMessage('');
    try { await operation(); setMessage(done); onChanged(); } catch (caught) { setError(errorText(caught, text('操作失败', 'Action failed'))); } finally { setBusy(false); }
  }
  const items = open.filter((decision) => (kinds[decision.id] ?? 'topic') !== 'none').map((decision) => ({ decisionId: decision.id, kind: (kinds[decision.id] ?? 'topic') as 'topic' | 'series' }));

  return <section className="cw-analytics-section cw-review-detail">
    <header className="cw-analytics-section__heading"><div><h2>{text('复盘详情', 'Review')}</h2>
      <p>{new Date(review.capturedAt).toLocaleString(zh ? 'zh-CN' : 'en-US')} · {review.policyVersion} · {text('窗口', 'Window')} {new Date(review.windowStart).toLocaleDateString()} – {new Date(review.windowEnd).toLocaleDateString()}{review.parentReviewId ? text(' · 修订复盘', ' · revision') : ''}</p></div>
      <div className="cw-analytics-section__actions"><Button size="sm" variant="ghost" onClick={onBack}>{text('返回列表', 'Back')}</Button><Button size="sm" variant="secondary" onClick={onRevise}>{text('基于此复盘修订', 'Revise')}</Button></div></header>
    <p className="cw-review-note">{review.note}</p>
    <ul className="cw-review-card__decisions">{review.decisions.map((decision) => <li key={decision.id}>
      <span><strong>{decision.evidence.title}</strong><small>{decision.rationale}</small></span>
      <span>{text('规则', 'Rule')} <Badge tone={actionTone(decision.recommendedAction)}>{actionLabel(decision.recommendedAction, zh)}</Badge> → <Badge tone={actionTone(decision.action)}>{actionLabel(decision.action, zh)}</Badge>
        {decision.action !== decision.recommendedAction && <Badge tone="warning">{text('人工覆写', 'Override')}</Badge>}
        <Link href={'/projects?projectId=' + encodeURIComponent(decision.projectId)}>{text('来源作品', 'Source work')}</Link></span>
    </li>)}</ul>

    <h3>{text('下一轮', 'Next round')}</h3>
    {open.length > 0 && <div className="cw-review-proposals">
      <p>{text('为每个决定选择后续形式。生成的是待确认提案，不会直接创建作品。', 'Choose a follow-up for each decision. This creates proposals to confirm, not works.')}</p>
      {open.map((decision) => <div className="cw-review-proposals__row" key={decision.id}>
        <span><strong>{decision.evidence.title}</strong><small>{actionLabel(decision.action, zh)} · {actionMeaning(decision.action, zh)}</small></span>
        <div className="cw-asset-toolbar__segments" role="radiogroup" aria-label={text('提案形式', 'Proposal kind')}>
          {(['topic', 'series', 'none'] as const).map((kind) => <button type="button" role="radio" key={kind} aria-checked={(kinds[decision.id] ?? 'topic') === kind} aria-pressed={(kinds[decision.id] ?? 'topic') === kind}
            onClick={() => setKinds((current) => ({ ...current, [decision.id]: kind }))}>{{ topic: text('续作选题', 'Follow-up'), series: text('新系列', 'New series'), none: text('不生成', 'Skip') }[kind]}</button>)}</div>
      </div>)}
      <Button size="sm" variant="primary" disabled={busy || !items.length} onClick={() => { void run(() => createFeedbackProposal(workspaceId, review.id, { requestKey: intentKey(intent, { reviewId: review.id, items }), items }), text(`已生成 ${items.length} 个待确认提案`, `${items.length} proposals created`)); }}>{text('生成提案', 'Create proposals')}</Button>
    </div>}
    {!open.length && !review.plans.length && <p className="cw-analytics-guidance">{text('所有决定都是暂缓，不能生成提案。补齐数据后可以基于此复盘新建修订。', 'All decisions are on hold. Record more data and create a revision.')}</p>}
    {review.plans.map((plan) => { const pending = plan.items.filter((item) => item.status === 'proposed');
      return <div className="cw-review-plan" key={plan.id}>
        <header><strong>{plan.title}</strong><small>{new Date(plan.periodStart).toLocaleDateString()} – {new Date(plan.periodEnd).toLocaleDateString()}</small></header>
        <ul>{plan.items.map((item) => <li key={item.id}>
          {item.status === 'proposed' ? <input type="checkbox" aria-label={item.title} checked={picked.includes(item.id)} onChange={(event) => setPicked((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /> : <span />}
          <span><strong>{item.title}</strong><small>{new Date(item.plannedFor).toLocaleDateString()} · {item.series?.name ?? ((item.metadata as { proposalKind?: string } | null)?.proposalKind === 'series' ? text('新系列', 'New series') : text('续作选题', 'Follow-up'))}</small></span>
          {item.project ? <Link href={'/projects?projectId=' + encodeURIComponent(item.project.id)}>{text('打开作品', 'Open work')}</Link>
            : <Badge tone={item.status === 'proposed' ? 'info' : 'neutral'}>{item.status === 'proposed' ? text('待确认', 'Proposed') : item.status}</Badge>}
        </li>)}</ul>
        {pending.length > 0 && <Button size="sm" variant="secondary" disabled={busy || !picked.some((id) => pending.some((item) => item.id === id))}
          onClick={() => { const ids = picked.filter((id) => pending.some((item) => item.id === id)); void run(() => confirmContentPlan(plan.id, { workspaceId, itemIds: ids }), text(`已确认 ${ids.length} 项并创建作品`, `Confirmed ${ids.length} and created works`)).then(() => setPicked([])); }}>
          {text('确认所选并创建作品', 'Confirm selected and create works')}</Button>}
      </div>; })}
    {message && <p role="status" className="cw-review-message">{message}</p>}
    {error && <p className="ms-field__error" role="alert">{error}</p>}
  </section>;
}
