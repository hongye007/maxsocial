'use client';

import { useState } from 'react';
import { publicGitHubRepository } from '@maxsocial/shared';
import { Button, Drawer, Input } from '../../ui/primitives';
import { creatorBase, creatorCommand, type CreatorContext } from './creator-api';

export function GitHubProjectSources({ project, repositories, zh, onSaved }: {
  project: CreatorContext['project'];
  repositories: Array<{ url: string | null; content: string }>;
  zh: boolean;
  onSaved: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(repositories.length !== 5);
  const [rows, setRows] = useState(() => Array.from({ length: 5 }, (_, index) => ({
    url: repositories[index]?.url ?? '',
    note: repositories[index]?.content ?? '',
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const urls = rows.map(row => publicGitHubRepository(row.url));
  const ready = urls.every(Boolean) && new Set(urls.map(url => url?.toLowerCase())).size === rows.length;

  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await creatorCommand(creatorBase(project.workspaceId, project.id) + '/github-sources', {
        expectedGeneration: project.generation,
        baseRevisionId: project.headRevisionId,
        repositories: rows.map((row, index) => ({ url: urls[index], note: row.note })),
      }, crypto.randomUUID());
      await onSaved();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Button size="sm" variant={repositories.length === 5 ? 'secondary' : 'primary'} onClick={() => setEditing(true)}>
      {repositories.length === 5 ? (zh ? '调整仓库名单' : 'Edit repository selection') : (zh ? '选定仓库' : 'Select repositories')}
    </Button>
    <Drawer isOpen={editing} onClose={() => { if (!busy) setEditing(false); }}
      title={zh ? '选定本期 GitHub 仓库' : 'Select GitHub repositories'}
      description={zh ? '按名次填入 5 个公开仓库主页，可附核验笔记。' : 'Enter five public repository homepages in rank order.'}>
    <form className="cw-library-dialog" onSubmit={event => { event.preventDefault(); void save(); }}>
    {rows.map((row, index) => <fieldset className="cw-source-edit-row" key={index} disabled={busy}>
      <legend>{zh ? `第 ${index + 1} 名` : `Rank ${index + 1}`}</legend>
      <Input label={zh ? `第 ${index + 1} 名仓库链接` : `Repository URL, rank ${index + 1}`}
        type="url" required value={row.url} placeholder="https://github.com/owner/repository" maxLength={200}
        onChange={event => setRows(previous => previous.map((item, i) => i === index ? { ...item, url: event.target.value } : item))}/>
      <label className="ms-field">
        <span className="ms-field__label">{zh ? `第 ${index + 1} 名核验笔记` : `Verification notes, rank ${index + 1}`}</span>
        <textarea className="ms-textarea" rows={2} maxLength={600} value={row.note}
          onChange={event => setRows(previous => previous.map((item, i) => i === index ? { ...item, note: event.target.value } : item))}/>
      </label>
    </fieldset>)}
    {error && <p role="alert" className="ms-inline-error">{error}</p>}
    <div className="ms-row-actions">
      <Button type="submit" variant="primary" disabled={!ready} isLoading={busy}>{zh ? '确认仓库名单' : 'Confirm repository selection'}</Button>
    </div>
    </form>
    </Drawer>
  </>;
}
