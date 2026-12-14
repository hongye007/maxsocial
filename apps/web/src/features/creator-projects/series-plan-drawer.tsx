'use client';

import { useState } from 'react';
import { Layers, Plus, Sparkles, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api/client';
import { Badge, Button, Drawer, Input, Select } from '../../ui/primitives';

type DedupItem = {
  url: string;
  normalizedUrl: string;
  used: boolean;
  duplicateInBatch: boolean;
  projects: Array<{ id: string; title: string; status: string; createdAt: string }>;
};

type DedupResult = {
  total: number;
  usedCount: number;
  freshCount: number;
  items: DedupItem[];
};

type EpisodeDraft = {
  id: string;
  title: string;
  angle: string;
  sources: Array<{ url: string; title?: string }>;
};

function extractUrls(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const urls: string[] = [];
  for (const line of lines) {
    const matches = line.match(/https?:\/\/[^\s,，;；)）>]+/gi);
    if (matches?.length) {
      urls.push(...matches);
    } else if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(line)) {
      urls.push(`https://github.com/${line}`);
    }
  }
  return urls;
}

function shortLabel(url: string): string {
  try {
    const u = new URL(url);
    const segs = u.pathname.split('/').filter(Boolean);
    if (u.hostname.includes('github.com') && segs.length >= 2) {
      return `${segs[0]}/${segs[1]}`;
    }
    return segs[segs.length - 1] || u.hostname;
  } catch {
    return url;
  }
}

export function SeriesPlanDrawer({
  workspaceId,
  isOpen,
  onClose,
  onCreated
}: {
  workspaceId: string;
  isOpen: boolean;
  onClose: () => void;
  onCreated: (firstProjectId: string) => Promise<void>;
}) {
  const [seriesName, setSeriesName] = useState('');
  const [rawInput, setRawInput] = useState('');
  const [perEpisode, setPerEpisode] = useState('4');
  const [dedup, setDedup] = useState<DedupResult | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleCheckAndSplit() {
    const urls = extractUrls(rawInput);
    if (!urls.length) {
      setError('请粘贴至少 1 条链接（支持完整 URL 或 GitHub `owner/repo` 格式，每行一条）。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<DedupResult>(`/workspaces/${workspaceId}/series-plan/dedup-check`, {
        method: 'POST',
        body: { urls }
      });
      setDedup(res);
      const fresh = res.items.filter((i) => !i.used && !i.duplicateInBatch);
      const chunkSize = Math.max(1, Math.min(10, Number(perEpisode) || 4));
      const baseTitle = seriesName.trim() || '系列专题';
      const nextEpisodes: EpisodeDraft[] = [];
      for (let i = 0; i < fresh.length; i += chunkSize) {
        const group = fresh.slice(i, i + chunkSize);
        const epNum = nextEpisodes.length + 1;
        nextEpisodes.push({
          id: `ep-${epNum}-${Date.now()}`,
          title: `${baseTitle} · 第 ${epNum} 期（${group.length} 个精选）`,
          angle: `围绕 ${group.map((g) => shortLabel(g.url)).join('、')} 展开实用拆解`,
          sources: group.map((g) => ({ url: g.url, title: shortLabel(g.url) }))
        });
      }
      if (!nextEpisodes.length) {
        setError('所有链接在当前工作区往期作品中都已使用过，请换一批新素材或手动添加分期。');
      }
      setEpisodes(nextEpisodes);
      if (!seriesName.trim()) setSeriesName(baseTitle);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '查重失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }

  function addManualEpisode() {
    const epNum = episodes.length + 1;
    const baseTitle = seriesName.trim() || '系列专题';
    setEpisodes((prev) => [
      ...prev,
      {
        id: `ep-${epNum}-${Date.now()}`,
        title: `${baseTitle} · 第 ${epNum} 期`,
        angle: '',
        sources: []
      }
    ]);
  }

  async function handleCreateSeries() {
    if (!seriesName.trim()) {
      setError('请先填写系列名称。');
      return;
    }
    const validEpisodes = episodes.filter((e) => e.title.trim().length > 0);
    if (!validEpisodes.length) {
      setError('请至少保留 1 期有效内容。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const created = await apiRequest<{
        series: { id: string; name: string };
        projects: Array<{ id: string; title: string; episodeIndex: number }>;
      }>(`/workspaces/${workspaceId}/series-plan/create`, {
        method: 'POST',
        body: {
          seriesName: seriesName.trim(),
          episodes: validEpisodes.map((e) => ({
            title: e.title.trim(),
            angle: e.angle.trim(),
            sources: e.sources,
            platforms: ['youtube', 'tiktok']
          }))
        }
      });
      const firstId = created.projects[0]?.id;
      onClose();
      setRawInput('');
      setDedup(null);
      setEpisodes([]);
      if (firstId) await onCreated(firstId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '批量创建失败。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="多期内容拆解与往期查重"
      description="粘贴一批链接或 GitHub 仓库，自动过滤工作区往期已做过的项目，一键拆成多期系列作品。"
    >
      <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 'var(--space-2)' }}>
          <Input
            label="系列名称"
            placeholder="例如：本周 GitHub 宝藏开源精选"
            value={seriesName}
            onChange={(e) => setSeriesName(e.target.value)}
          />
          <Select
            label="每期条数"
            value={perEpisode}
            onChange={(e) => setPerEpisode(e.target.value)}
          >
            <option value="3">每期 3 条</option>
            <option value="4">每期 4 条</option>
            <option value="5">每期 5 条</option>
          </Select>
        </div>

        <label className="ms-field">
          <span className="ms-field__label">待拆解素材链接（每行一条 URL 或 `owner/repo`）</span>
          <textarea
            className="ms-input ms-textarea"
            rows={6}
            placeholder={'https://github.com/owner/repo-1\nhttps://github.com/owner/repo-2\nowner/repo-3'}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
          />
        </label>

        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <Button variant="primary" size="sm" disabled={busy} onClick={() => void handleCheckAndSplit()}>
            <Sparkles size={14} aria-hidden="true" />
            {busy ? '查重拆解中…' : '往期查重并自动拆期'}
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={addManualEpisode}>
            <Plus size={14} aria-hidden="true" />
            手动新增一期
          </Button>
        </div>

        {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}

        {dedup ? (
          <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', display: 'grid', gap: 'var(--space-2)' }}>
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
              <strong style={{ fontSize: 'var(--text-sm)' }}>查重结果</strong>
              <Badge tone="success">新素材 {dedup.freshCount}</Badge>
              {dedup.usedCount > 0 ? <Badge tone="warning">往期已讲 {dedup.usedCount}</Badge> : null}
            </div>
            {dedup.items.filter((i) => i.used).length > 0 ? (
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', display: 'grid', gap: '4px' }}>
                {dedup.items.filter((i) => i.used).map((item) => (
                  <div key={item.url}>
                    已过滤：{shortLabel(item.url)}（曾用于《{item.projects[0]?.title ?? '历史作品'}》）
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {episodes.length > 0 ? (
          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 'var(--text-sm)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Layers size={14} aria-hidden="true" />
                将创建以下 {episodes.length} 期作品
              </strong>
            </div>
            {episodes.map((ep, idx) => (
              <div
                key={ep.id}
                style={{
                  padding: 'var(--space-3)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  display: 'grid',
                  gap: 'var(--space-2)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <Badge tone="info">第 {idx + 1} 期</Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEpisodes((prev) => prev.filter((item) => item.id !== ep.id))}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    移除
                  </Button>
                </div>
                <Input
                  label="本期标题"
                  value={ep.title}
                  onChange={(e) => setEpisodes((prev) => prev.map((item) => item.id === ep.id ? { ...item, title: e.target.value } : item))}
                />
                <Input
                  label="核心切入点 / 串联角度"
                  value={ep.angle}
                  onChange={(e) => setEpisodes((prev) => prev.map((item) => item.id === ep.id ? { ...item, angle: e.target.value } : item))}
                />
                {ep.sources.length > 0 ? (
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                    包含来源：{ep.sources.map((s) => s.title || s.url).join(' · ')}
                  </div>
                ) : null}
              </div>
            ))}

            <Button variant="primary" disabled={busy} onClick={() => void handleCreateSeries()}>
              {busy ? '正在批量创建…' : `确认创建 ${episodes.length} 期作品并进入第 1 期`}
            </Button>
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}
