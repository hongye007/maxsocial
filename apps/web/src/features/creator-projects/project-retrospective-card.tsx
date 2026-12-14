'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, RefreshCw, Sparkles, XCircle } from 'lucide-react';
import type { ProjectRetrospectiveRecord } from '@maxsocial/shared';
import {
  adoptRetrospectiveProposal,
  dismissRetrospectiveProposal,
  listProjectRetrospectives,
  runProjectRetrospective
} from '../../lib/api/client';
import { Button } from '../../ui/primitives';

const dimensionLabels = {
  script: ['口播稿', 'Script'],
  video: ['成片视频', 'Video'],
  process: ['生产过程', 'Process']
} as const;

const categoryLabels: Record<string, readonly [string, string]> = {
  script: ['口播规则', 'Script'],
  visual: ['画面与字幕', 'Visual'],
  process: ['生产流程', 'Process'],
  template_default: ['默认参数', 'Defaults']
};

export function ProjectRetrospectiveCard({
  workspaceId,
  projectId,
  zh,
  refreshKey
}: {
  workspaceId: string;
  projectId: string;
  zh: boolean;
  refreshKey?: string | number;
}) {
  const [records, setRecords] = useState<ProjectRetrospectiveRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const items = await listProjectRetrospectives(workspaceId, projectId);
      setRecords(items);
      if (items[0] && items[0].proposals.some((p) => p.decision === 'pending')) {
        setExpanded(true);
      }
    } catch {
      // keep silent on initial fetch if unavailable
    } finally {
      setLoading(false);
    }
  }, [workspaceId, projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function handleRun() {
    setRunning(true);
    setError('');
    try {
      const created = await runProjectRetrospective(workspaceId, projectId);
      setRecords((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      setExpanded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : (zh ? '复盘分析失败，请重试。' : 'Retrospective failed.'));
    } finally {
      setRunning(false);
    }
  }

  async function handleAdopt(retroId: string, proposalId: string) {
    setBusyProposalId(proposalId);
    setError('');
    try {
      const { retrospective } = await adoptRetrospectiveProposal(workspaceId, retroId, proposalId);
      setRecords((prev) => prev.map((r) => (r.id === retrospective.id ? retrospective : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : (zh ? '采纳失败，请重试。' : 'Could not adopt proposal.'));
    } finally {
      setBusyProposalId(null);
    }
  }

  async function handleDismiss(retroId: string, proposalId: string) {
    setBusyProposalId(proposalId);
    setError('');
    try {
      const retrospective = await dismissRetrospectiveProposal(workspaceId, retroId, proposalId);
      setRecords((prev) => prev.map((r) => (r.id === retrospective.id ? retrospective : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : (zh ? '操作失败，请重试。' : 'Could not dismiss proposal.'));
    } finally {
      setBusyProposalId(null);
    }
  }

  const latest = records[0] ?? null;
  const pendingCount = latest ? latest.proposals.filter((p) => p.decision === 'pending').length : 0;

  return (
    <section className="cw-retro-card" aria-label={zh ? '项目复盘与自进化' : 'Project retrospective'}>
      <header className="cw-retro-card__head">
        <button
          type="button"
          className="cw-retro-card__toggle"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
          <Sparkles size={14} aria-hidden="true" />
          <strong>{zh ? '项目复盘' : 'Retrospective'}</strong>
          {latest ? (
            <span className="cw-retro-badge" data-verdict={latest.verdict}>
              {latest.verdict === 'optimal'
                ? (zh ? '无需优化' : 'Optimal')
                : latest.verdict === 'blocked'
                  ? (zh ? '失败复盘' : 'Blocked')
                  : pendingCount > 0
                    ? (zh ? `${pendingCount} 条优化建议` : `${pendingCount} suggestions`)
                    : (zh ? '建议已处理' : 'Reviewed')}
            </span>
          ) : (
            <span className="cw-retro-badge" data-verdict="idle">
              {loading ? (zh ? '加载中…' : 'Loading…') : (zh ? '未分析' : 'Not run')}
            </span>
          )}
        </button>
        <Button size="sm" variant="ghost" isLoading={running} disabled={running} onClick={() => void handleRun()}>
          <RefreshCw size={13} aria-hidden="true" />
          {latest ? (zh ? '重新复盘' : 'Re-analyze') : (zh ? '立即复盘' : 'Analyze')}
        </Button>
      </header>

      {latest && !expanded && (
        <p className="cw-retro-card__summary">{latest.summary}</p>
      )}

      {error && <p className="cw-retro-card__error">{error}</p>}

      {expanded && latest && (
        <div className="cw-retro-card__body">
          <p className="cw-retro-card__summary">{latest.summary}</p>

          <div className="cw-retro-dims">
            {(['script', 'video', 'process'] as const).map((key) => {
              const dim = latest.dimensions[key];
              return (
                <div key={key} className="cw-retro-dim" data-status={dim.status}>
                  <div className="cw-retro-dim__head">
                    <span>{zh ? dimensionLabels[key][0] : dimensionLabels[key][1]}</span>
                    <em>
                      {dim.status === 'good'
                        ? (zh ? '良好' : 'Good')
                        : dim.status === 'needs_attention'
                          ? (zh ? '可优化' : 'Needs attention')
                          : dim.status === 'failed'
                            ? (zh ? '异常' : 'Failed')
                            : (zh ? '无数据' : 'N/A')}
                    </em>
                  </div>
                  <p>{dim.summary}</p>
                </div>
              );
            })}
          </div>

          {latest.proposals.length > 0 ? (
            <div className="cw-retro-proposals">
              {latest.proposals.map((prop) => {
                const cat = categoryLabels[prop.category] ?? [prop.category, prop.category];
                const busy = busyProposalId === prop.id;
                return (
                  <article key={prop.id} className="cw-retro-proposal" data-decision={prop.decision}>
                    <div className="cw-retro-proposal__head">
                      <span className="cw-retro-proposal__cat">{zh ? cat[0] : cat[1]}</span>
                      <strong>{prop.title}</strong>
                    </div>
                    <p className="cw-retro-proposal__rationale">{prop.rationale}</p>
                    <p className="cw-retro-proposal__action">
                      <span>{zh ? '优化方式：' : 'How: '}</span>
                      {prop.action}
                    </p>
                    <div className="cw-retro-proposal__foot">
                      {prop.decision === 'adopted' ? (
                        <span className="cw-retro-decision" data-state="adopted">
                          <CheckCircle2 size={13} aria-hidden="true" />
                          {zh ? '已采纳并沉淀为团队进化规则' : 'Adopted into workspace rules'}
                        </span>
                      ) : prop.decision === 'dismissed' ? (
                        <span className="cw-retro-decision" data-state="dismissed">
                          <XCircle size={13} aria-hidden="true" />
                          {zh ? '已忽略' : 'Dismissed'}
                        </span>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            isLoading={busy}
                            disabled={busy}
                            onClick={() => void handleAdopt(latest.id, prop.id)}
                          >
                            {zh ? '采纳并应用到后续创作' : 'Adopt rule'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void handleDismiss(latest.id, prop.id)}
                          >
                            {zh ? '暂不采纳' : 'Dismiss'}
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="cw-retro-card__optimal">
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>{zh ? '本次未发现需要调整的优化点，保持当前创作节奏即可。' : 'No optimization needed for this run.'}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
