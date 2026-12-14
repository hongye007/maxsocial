'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import type { WorkspaceEvolutionRuleRecord } from '@maxsocial/shared';
import { listWorkspaceEvolutionRules, updateWorkspaceEvolutionRule } from '../../lib/api/client';
import { Button } from '../../ui/primitives';

const categoryNames: Record<string, readonly [string, string]> = {
  script: ['口播规则', 'Script'],
  visual: ['画面与字幕', 'Visual'],
  process: ['生产流程', 'Process'],
  template_default: ['默认参数', 'Defaults']
};

export function EvolutionRulesPanel({ workspaceId, zh }: { workspaceId: string; zh: boolean }) {
  const [rules, setRules] = useState<WorkspaceEvolutionRuleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRules(await listWorkspaceEvolutionRules(workspaceId));
    } catch {
      setRules([]);
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(ruleId: string, status: WorkspaceEvolutionRuleRecord['status']) {
    setBusyId(ruleId);
    try {
      const updated = await updateWorkspaceEvolutionRule(workspaceId, ruleId, { status });
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="cw-evolution-panel" aria-label={zh ? '团队进化规则' : 'Workspace evolution rules'}>
      <header className="cw-evolution-panel__head">
        <div>
          <h3>
            <Sparkles size={15} aria-hidden="true" />
            <span>{zh ? '自进化规则库' : 'Self-Evolution Rules'}</span>
          </h3>
          <p>
            {zh
              ? '从历史项目复盘中人工采纳的规则会自动注入后续创作；可随时暂停或回滚。'
              : 'Rules adopted from project retrospectives automatically guide future creations; pause or revert anytime.'}
          </p>
        </div>
      </header>

      {loading ? (
        <p className="cw-evolution-panel__empty">{zh ? '加载中…' : 'Loading…'}</p>
      ) : rules.length === 0 ? (
        <p className="cw-evolution-panel__empty">
          {zh
            ? '暂无已采纳的进化规则。作品完成或失败后可在作品页「项目复盘」中一键采纳优化建议。'
            : 'No adopted evolution rules yet. Adopt suggestions from any project retrospective card.'}
        </p>
      ) : (
        <div className="cw-evolution-list">
          {rules.map((rule) => {
            const cat = categoryNames[rule.category] ?? [rule.category, rule.category];
            const busy = busyId === rule.id;
            return (
              <div key={rule.id} className="cw-evolution-row" data-status={rule.status}>
                <div className="cw-evolution-row__copy">
                  <div className="cw-evolution-row__meta">
                    <span className="cw-retro-proposal__cat">{zh ? cat[0] : cat[1]}</span>
                    <strong>{rule.title}</strong>
                    <span className="cw-evolution-row__count">
                      {zh ? `已应用 ${rule.appliedCount} 次` : `Applied ${rule.appliedCount}×`}
                    </span>
                  </div>
                  <p>{rule.instruction}</p>
                </div>
                <div className="cw-evolution-row__actions">
                  {rule.status === 'active' ? (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus(rule.id, 'paused')}>
                      <Pause size={13} aria-hidden="true" />
                      {zh ? '暂停' : 'Pause'}
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void setStatus(rule.id, 'active')}>
                      <Play size={13} aria-hidden="true" />
                      {zh ? '启用' : 'Enable'}
                    </Button>
                  )}
                  {rule.status !== 'reverted' && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus(rule.id, 'reverted')}>
                      <RotateCcw size={13} aria-hidden="true" />
                      {zh ? '回滚' : 'Revert'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
