'use client';

import { useEffect, useState } from 'react';
import { getApiBaseUrl, getStoredAuthToken } from '../../lib/api/client';
import { Button } from '../../ui/primitives';

export type RuntimeSkillSample = { taskId: string; artifactId: string; provider: string; commit: string };
const providerNames: Record<string, string> = {
  codex_cli: 'Codex', claude_cli: 'Claude Code', opencode_cli: 'OpenCode', antigravity_cli: 'Antigravity'
};

export function RuntimeSkillPreview({ workspaceId, sample, zh }: { workspaceId: string; sample: RuntimeSkillSample; zh: boolean }) {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => () => { if (source) URL.revokeObjectURL(source); }, [source]);

  async function open() {
    setError('');
    setLoading(true);
    try {
      const token = getStoredAuthToken();
      const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/agent-tasks/${sample.taskId}/artifacts/${sample.artifactId}/content`, {
        headers: token ? { authorization: `Bearer ${token}` } : {}
      });
      if (!response.ok) throw new Error(zh ? '无法读取样片。' : 'Could not load the sample.');
      setSource(URL.createObjectURL(await response.blob()));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return <section className="cw-conversation-message" aria-label={zh ? 'Skill 样片' : 'Skill sample'}>
    <p>Lemo-Opuscar · {providerNames[sample.provider] ?? sample.provider} · <code>{sample.commit.slice(0, 8)}</code></p>
    {source ? <video src={source} controls width="100%" aria-label={zh ? 'Skill 样片预览' : 'Skill sample preview'} />
      : <Button size="sm" variant="secondary" isLoading={loading} onClick={() => void open()}>{zh ? '预览样片' : 'Preview sample'}</Button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
