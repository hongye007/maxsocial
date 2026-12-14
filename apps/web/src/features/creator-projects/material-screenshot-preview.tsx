'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { apiRequest, getApiBaseUrl, getStoredAuthToken } from '../../lib/api/client';
import { Button, Select } from '../../ui/primitives';
import { creatorBase } from './creator-api';

export function screenshotPageLabel(url: string, zh: boolean) {
  const [owner, repository, page] = url.replace('https://github.com/', '').split('/');
  const name = [owner, repository?.replace('#readme', '')].filter(Boolean).join('/');
  const type = url.endsWith('#readme') ? 'README'
    : page === 'commits' ? (zh ? '提交历史' : 'Commits')
    : page === 'releases' ? (zh ? '版本发布' : 'Releases') : (zh ? '仓库首页' : 'Repository');
  return `${name} · ${type}`;
}

export function MaterialScreenshotPreview({ workspaceId, projectId, versionIds, pages, zh }: {
  workspaceId: string;
  projectId: string;
  versionIds: string[];
  pages: string[];
  zh: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState<{ version: string; url: string } | null>(null);
  const [failed, setFailed] = useState<string>();
  const version = versionIds[index] ?? versionIds[0];
  const label = pages[index] ? screenshotPageLabel(pages[index], zh) : (zh ? `截图 ${index + 1}` : `Screenshot ${index + 1}`);

  useEffect(() => {
    if (!version) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void (async () => {
      const library = await apiRequest<{ refs: Array<{ id: string; file: { id: string }; version: { id: string; contentType: string } }> }>(
        creatorBase(workspaceId, projectId) + '/library', { timeoutMs: 15000 });
      if (controller.signal.aborted) return;
      const ref = library.refs.find(item => item.version.id === version && item.version.contentType === 'image/png');
      if (!ref) throw new Error('Screenshot not found');
      const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/files/${ref.file.id}/versions/${version}/content?scopeReferenceId=${ref.id}`,
        { headers: { Authorization: 'Bearer ' + getStoredAuthToken() },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
      if (!response.ok) throw new Error('Screenshot unavailable');
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setPreview({ version, url: objectUrl });
    })().catch(() => { if (!controller.signal.aborted) setFailed(version); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [workspaceId, projectId, version, retry]);

  function select(next: number) {
    setFailed(undefined);
    setPreview(null);
    setIndex(next);
  }

  return <div className="cw-material-preview">
    <Select label={zh ? '查看哪张截图' : 'Screenshot to view'} value={String(index)}
      onChange={event => select(Number(event.target.value))}>
      {versionIds.map((id, i) => <option key={id} value={i}>
        {pages[i] ? screenshotPageLabel(pages[i], zh) : (zh ? `截图 ${i + 1}` : `Screenshot ${i + 1}`)}
      </option>)}
    </Select>
    {preview?.version === version && <Image className="cw-material-preview-image" unoptimized
      src={preview.url} width={1440} height={1080} alt={label}/>}
    {failed === version && <div className="ms-row-actions">
      <p role="alert">{zh ? '截图加载失败。' : 'Could not load the screenshot.'}</p>
      <Button size="sm" onClick={() => { setFailed(undefined); setRetry(value => value + 1); }}>{zh ? '重试' : 'Retry'}</Button>
    </div>}
    {preview?.version !== version && failed !== version && <p role="status">{zh ? '正在加载截图…' : 'Loading screenshot…'}</p>}
  </div>;
}
