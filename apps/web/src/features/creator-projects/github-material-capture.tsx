'use client';

import { useState } from 'react';
import { publicGitHubPage } from '@maxsocial/shared';
import { getMaxSocialDesktop } from '../../lib/desktop/client';
import { Button } from '../../ui/primitives';
import type { MaterialNeed } from './material-preparation';

export function isGitHubScreenshot(need: MaterialNeed, githubContext = false) {
  const text = need.description + ' ' + (need.draft ?? '');
  return need.type === 'screenshot' && need.method === 'user'
    && (/github/i.test(text) || (githubContext && /\breleases\b|readme|仓库首页|仓库主页|提交记录/i.test(text)))
    && !/私有|内部|\bprivate\b/i.test(text);
}

function pagesFromText(text: string) {
  return [...new Set((text.match(/https:\/\/github\.com\/[^\s，。；、<>()`"'\]]+/gi) ?? [])
    .map(publicGitHubPage).filter((url): url is string => Boolean(url)))];
}

function captureTargets(need: MaterialNeed, pages: string[]) {
  const text = need.description + ' ' + (need.draft ?? '');
  const evidence = /releases|发布记录|版本发布|提交记录/i.test(text);
  const readme = /readme/i.test(text);
  return [...new Set(pages.flatMap((url) => {
    if (/\/(?:releases|commits)$|#readme$/.test(url)) return [url];
    return [
      ...(!evidence || readme || /仓库首页|仓库主页|homepage/i.test(text) ? [url] : []),
      ...(readme ? [url + '#readme'] : []),
      ...(evidence ? [url + '/releases'] : []),
    ];
  }))];
}

export function GitHubMaterialCapture({ need, sourceUrls, selectedUrls, replacement, zh, disabled, onUpload, onSave }: {
  need: MaterialNeed;
  sourceUrls: string[];
  selectedUrls: string;
  replacement?: string;
  zh: boolean;
  disabled: boolean;
  onUpload: (file: File, githubSourceUrl: string) => Promise<{ versionId: string }>;
  onSave: (versionIds: string[], urls: string[]) => Promise<void>;
}) {
  const explicit = pagesFromText(need.description + ' ' + (need.draft ?? ''));
  const minimum = !replacement && /(?:五个|5\s*个)项目|five (?:projects|repositories)/i.test(need.description) ? 5 : 1;
  const confirmed = [...new Set(sourceUrls.map(publicGitHubPage).filter((url): url is string => Boolean(url)))];
  const suggested = explicit.length ? explicit : confirmed.length >= minimum && (minimum === 5 || confirmed.length === 1
    || /候选|candidate/i.test(need.description)) ? confirmed : [];
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState<Record<string, { versionId: string; source: string }>>({});
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const pages = replacement ? [replacement] : selectedUrls.trim() ? pagesFromText(selectedUrls) : suggested;
  const count = new Set(pages.map((url) => url.replace(/\/(?:releases|commits)$|#readme$/g, '').toLowerCase())).size;
  const targets = replacement ? pages : captureTargets(need, pages);
  const capture = getMaxSocialDesktop()?.materialCapture;

  async function run() {
    if (!capture || busy || count < minimum || targets.length > 15) return;
    setBusy(true);
    setError('');
    const versions = { ...completed };
    let currentUrl = '';
    try {
      for (const [index, url] of targets.entries()) {
        currentUrl = url;
        setProgress(zh ? `正在抓取 ${index + 1}/${targets.length}` : `Capturing ${index + 1}/${targets.length}`);
        if (versions[url]) continue;
        const result = await capture.github(url);
        const bytes = Uint8Array.from(atob(result.png), (character) => character.charCodeAt(0));
        const { versionId } = await onUpload(new File([bytes], result.filename, { type: 'image/png' }), result.url);
        versions[url] = { versionId, source: result.url };
        setCompleted({ ...versions });
      }
      currentUrl = '';
      await onSave(targets.map((url) => versions[url].versionId), targets.map((url) => versions[url].source));
    } catch {
      setError(currentUrl
        ? (zh ? `未能保存该页面截图，可重试：${currentUrl}` : `Could not save this screenshot. Retry: ${currentUrl}`)
        : (zh ? '截图已上传，素材记录未能保存，可重试。' : 'Screenshots uploaded. Retry saving the material record.'));
    } finally {
      setBusy(false);
      setProgress('');
    }
  }

  return <div className="ms-field">
    {targets.length > 0 && <small>{zh ? `将抓取 ${count} 个仓库的 ${targets.length} 个页面`
      : `Capture ${targets.length} pages from ${count} repositories`}</small>}
    {count < minimum && <small>{zh ? `需要 ${minimum} 个已选定的 GitHub 仓库。截图由 MaxSocial 保存到项目素材库。`
      : `Choose ${minimum} GitHub repositories. MaxSocial saves the screenshots to the project library.`}</small>}
    {!capture && <small>{zh ? '请在 Mac 客户端打开此清单以抓取网页。' : 'Open this checklist in the Mac app to capture pages.'}</small>}
    <Button size="sm" disabled={disabled || count < minimum || targets.length > 15 || !capture} isLoading={busy}
      onClick={() => void run()}>{replacement ? (zh ? '重新抓取此页' : 'Recapture this page')
        : (zh ? '抓取并保存截图' : 'Capture and save screenshots')}</Button>
    {progress && <small role="status">{progress}</small>}
    {error && <p className="ms-inline-error" role="alert">{error}</p>}
  </div>;
}
