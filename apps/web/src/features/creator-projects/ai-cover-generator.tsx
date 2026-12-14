'use client';

import { useEffect, useState } from 'react';
import { Check, Download, Image as ImageIcon, Maximize2, RotateCcw, Save, Sparkles, X } from 'lucide-react';
import { apiRequest, getApiBaseUrl, getStoredAuthToken } from '../../lib/api/client';
import { Button } from '../../ui/primitives';
import { creatorBase, creatorCommand, fetchProjectFile } from './creator-api';
import {
  COVER_GENRES,
  COVER_PROMPT_PRESETS,
  COVER_RATIOS,
  buildCoverPrompt,
  defaultCoverRatioForPlatform,
  getPresetConfig,
  isPortraitPreset,
  presetLabel,
  type CoverAspectRatio,
  type CoverGenreId,
  type CoverPromptPresetId
} from './cover-designer';
import { compositePortraitCover } from './cover-compositor';
import { WorkspaceAssetPicker, type WorkspacePickerAsset } from '../character-swap/workspace-asset-picker';
import { inferMediaSubTag, loadTaxonomyOverrides } from '../creator-ui/media-taxonomy';

type GeneratedCoverCandidate = {
  id: string;
  ratio: CoverAspectRatio | null;
  preset?: CoverPromptPresetId;
  prompt?: string;
  url: string;
  blob: Blob;
  rawBlob?: Blob;
  filename: string;
  saved?: boolean;
};

type ProjectLibraryResponse = {
  refs: Array<{
    id: string;
    role: string;
    file: { id: string; defaultName: string };
    version: { id: string; filename: string; contentType: string; createdAt: string };
  }>;
};

function parseRatioFromFilename(filename: string): CoverAspectRatio | null {
  if (/4x5/i.test(filename)) return '4:5';
  if (/9x16/i.test(filename)) return '9:16';
  if (/16x9/i.test(filename)) return '16:9';
  return null;
}

function isCoverLibraryItem(filename: string, contentType: string): boolean {
  if (!contentType.startsWith('image/')) return false;
  return /^(atomflow-|cover-)/i.test(filename);
}

export function AiCoverGenerator({
  workspaceId,
  projectId,
  platform,
  platformLabel,
  contentType = 'video',
  title,
  body,
  initialCoverUrl,
  onSaved
}: {
  workspaceId: string;
  projectId: string;
  platform?: string;
  platformLabel?: string;
  contentType?: 'video' | 'image' | 'text';
  title: string;
  body?: string;
  initialCoverUrl?: string | null;
  onSaved?: (savedUrl: string) => Promise<void> | void;
}) {
  const [ratio, setRatio] = useState<CoverAspectRatio>(() => defaultCoverRatioForPlatform(platform));
  const [genre, setGenre] = useState<CoverGenreId>('pure_optical');
  const [preset, setPreset] = useState<CoverPromptPresetId>('A1_wind_blown_minimal');
  const [enableTypography, setEnableTypography] = useState(true);
  const [mastheadText, setMastheadText] = useState(() => getPresetConfig('A1_wind_blown_minimal').defaultMasthead);
  const [headlineText, setHeadlineText] = useState(() => getPresetConfig('A1_wind_blown_minimal').defaultHeadline);
  const [sublineText, setSublineText] = useState(() => getPresetConfig('A1_wind_blown_minimal').defaultSubline);
  const [issueText, setIssueText] = useState(() => getPresetConfig('A1_wind_blown_minimal').defaultIssue);
  const [compositing, setCompositing] = useState(false);
  const [portraitAssets, setPortraitAssets] = useState<WorkspacePickerAsset[]>([]);
  const [referenceImageVersionId, setReferenceImageVersionId] = useState('');
  const [prompt, setPrompt] = useState(() =>
    buildCoverPrompt({
      preset: 'A1_wind_blown_minimal',
      ratio: defaultCoverRatioForPlatform(platform),
      title,
      body,
      contentType,
      platformLabel,
      hasReferenceImage: false
    })
  );
  const [promptDirty, setPromptDirty] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [candidates, setCandidates] = useState<GeneratedCoverCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setRatio(defaultCoverRatioForPlatform(platform));
  }, [platform]);

  useEffect(() => {
    let active = true;
    void apiRequest<WorkspacePickerAsset[]>(`/workspaces/${workspaceId}/reusable-media`)
      .then((list) => {
        if (!active || !Array.isArray(list)) return;
        const overrides = loadTaxonomyOverrides(workspaceId);
        const filtered = list.filter((asset) => {
          if (!asset.version.contentType.startsWith('image/')) return false;
          const tag = inferMediaSubTag(asset as never, overrides);
          return tag === 'makeup_ref' || tag === 'portrait';
        });
        setPortraitAssets(filtered);
        if (filtered.length > 0) {
          setReferenceImageVersionId((prev) => prev || filtered[0]!.versionId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [workspaceId]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  // Load previously generated & saved covers for this project so they persist across visits and platforms
  useEffect(() => {
    let disposed = false;
    const createdUrls: string[] = [];
    setLoadingExisting(true);
    void apiRequest<ProjectLibraryResponse>(`${creatorBase(workspaceId, projectId)}/library`)
      .then(async (library) => {
        if (disposed) return;
        const seenVersions = new Set<string>();
        const imageRefs = (library.refs ?? [])
          .filter((ref) => {
            if (!isCoverLibraryItem(ref.version.filename, ref.version.contentType)) return false;
            if (seenVersions.has(ref.version.id)) return false;
            seenVersions.add(ref.version.id);
            return true;
          })
          .slice(0, 8);

        const loaded: GeneratedCoverCandidate[] = [];
        for (const ref of imageRefs) {
          if (disposed) break;
          try {
            const blob = await fetchProjectFile(workspaceId, {
              fileId: ref.file.id,
              versionId: ref.version.id,
              referenceId: ref.id
            });
            if (disposed) break;
            const url = URL.createObjectURL(blob);
            createdUrls.push(url);
            loaded.push({
              id: ref.version.id,
              ratio: parseRatioFromFilename(ref.version.filename),
              url,
              blob,
              filename: ref.version.filename,
              saved: /^cover-/i.test(ref.version.filename)
            });
          } catch {
            // skip unreadable legacy file
          }
        }
        if (disposed) return;
        setCandidates((current) => {
          const existingIds = new Set(current.map((item) => item.id));
          const merged = [...current, ...loaded.filter((item) => !existingIds.has(item.id))];
          return merged.slice(0, 12);
        });
        if (loaded.length > 0) {
          const targetRatio = defaultCoverRatioForPlatform(platform);
          const preferred = loaded.find((item) => item.saved && item.ratio === targetRatio)
            ?? loaded.find((item) => item.ratio === targetRatio)
            ?? loaded.find((item) => item.saved)
            ?? loaded[0];
          setSelectedId((current) => current ?? preferred?.id ?? null);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!disposed) setLoadingExisting(false);
      });

    return () => {
      disposed = true;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [platform, projectId, workspaceId]);

  useEffect(() => {
    if (promptDirty) return;
    setPrompt(
      buildCoverPrompt({
        preset,
        ratio,
        title,
        body,
        contentType,
        platformLabel,
        hasReferenceImage: isPortraitPreset(preset) && Boolean(referenceImageVersionId)
      })
    );
  }, [body, contentType, platformLabel, preset, promptDirty, ratio, referenceImageVersionId, title]);

  const activeCandidate = candidates.find((item) => item.id === selectedId) ?? candidates[0] ?? null;
  const displayUrl = activeCandidate?.url ?? initialCoverUrl ?? null;

  function selectRatio(nextRatio: CoverAspectRatio) {
    setRatio(nextRatio);
    setPromptDirty(false);
    setPrompt(
      buildCoverPrompt({
        preset,
        ratio: nextRatio,
        title,
        body,
        contentType,
        platformLabel,
        hasReferenceImage: isPortraitPreset(preset) && Boolean(referenceImageVersionId)
      })
    );
  }

  function selectGenre(nextGenre: CoverGenreId) {
    setGenre(nextGenre);
    const first = COVER_PROMPT_PRESETS.find((item) => item.genre === nextGenre);
    if (first) selectPreset(first.id);
  }

  function selectPreset(nextPreset: CoverPromptPresetId) {
    const cfg = getPresetConfig(nextPreset);
    setGenre(cfg.genre);
    setPreset(nextPreset);
    setMastheadText(cfg.defaultMasthead);
    setHeadlineText(cfg.defaultHeadline);
    setSublineText(cfg.defaultSubline);
    setIssueText(cfg.defaultIssue);
    setPromptDirty(false);
    setPrompt(
      buildCoverPrompt({
        preset: nextPreset,
        ratio,
        title,
        body,
        contentType,
        platformLabel,
        hasReferenceImage: isPortraitPreset(nextPreset) && Boolean(referenceImageVersionId)
      })
    );
  }

  async function handleRecompositeCurrent() {
    if (!activeCandidate || compositing) return;
    const sourceBlob = activeCandidate.rawBlob ?? activeCandidate.blob;
    setCompositing(true);
    setError(null);
    try {
      const targetRatio = activeCandidate.ratio ?? ratio;
      const finalBlob = enableTypography
        ? await compositePortraitCover(sourceBlob, {
            preset,
            ratio: targetRatio,
            masthead: mastheadText,
            headline: headlineText,
            subline: sublineText,
            issueTag: issueText
          })
        : sourceBlob;
      const nextUrl = URL.createObjectURL(finalBlob);
      setCandidates((current) =>
        current.map((item) =>
          item.id === activeCandidate.id
            ? {
                ...item,
                preset,
                blob: finalBlob,
                rawBlob: sourceBlob,
                url: nextUrl,
                saved: false
              }
            : item
        )
      );
      setNotice(enableTypography ? '已实时套用矢量封面排版（0 生图消耗）。' : '已切换为纯净无字底图。');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '封面排版合成失败。');
    } finally {
      setCompositing(false);
    }
  }

  function resetPrompt() {
    setPromptDirty(false);
    setPrompt(
      buildCoverPrompt({
        preset,
        ratio,
        title,
        body,
        contentType,
        platformLabel,
        hasReferenceImage: isPortraitPreset(preset) && Boolean(referenceImageVersionId)
      })
    );
  }

  async function handleGenerate() {
    if (generating || !prompt.trim()) return;
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const useRefId = isPortraitPreset(preset) && referenceImageVersionId ? referenceImageVersionId : undefined;
      const asset = await creatorCommand<{ fileId?: string; versionId: string; referenceId?: string }>(
        `${creatorBase(workspaceId, projectId)}/library/generate-image`,
        {
          prompt: prompt.trim(),
          aspectRatio: ratio,
          ...(useRefId ? { referenceImageVersionId: useRefId } : {})
        },
        crypto.randomUUID(),
        180_000
      );
      if (!asset.fileId || !asset.versionId || !asset.referenceId) {
        throw new Error('生图完成但未返回完整文件引用，请稍后重试。');
      }
      const rawBlob = await fetchProjectFile(workspaceId, {
        fileId: asset.fileId,
        versionId: asset.versionId,
        referenceId: asset.referenceId
      });
      const finalBlob = enableTypography
        ? await compositePortraitCover(rawBlob, {
            preset,
            ratio,
            masthead: mastheadText,
            headline: headlineText,
            subline: sublineText,
            issueTag: issueText
          })
        : rawBlob;
      const objectUrl = URL.createObjectURL(finalBlob);
      const ext = finalBlob.type === 'image/jpeg' ? 'jpg' : 'png';
      const nextCandidate: GeneratedCoverCandidate = {
        id: asset.versionId,
        ratio,
        preset,
        prompt: prompt.trim(),
        url: objectUrl,
        blob: finalBlob,
        rawBlob,
        filename: `cover-${platform ?? 'main'}-${ratio.replace(':', 'x')}.${ext}`
      };
      setCandidates((current) => [nextCandidate, ...current].slice(0, 12));
      setSelectedId(nextCandidate.id);
      setNotice(`已生成 ${ratio} 封面（${presetLabel(preset)}），可微调文字实时重排版或点击「保存为作品封面」。`);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'AI 生图失败，请先在「设置 → 创作工具」确认已启用生图服务。'
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleSave() {
    if (!activeCandidate || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const token = getStoredAuthToken();
      const form = new FormData();
      const targetRatio = activeCandidate.ratio ?? ratio;
      const ext = activeCandidate.blob.type === 'image/jpeg' ? 'jpg' : 'png';
      const saveFilename = `cover-${platform ?? 'main'}-${targetRatio.replace(':', 'x')}.${ext}`;
      form.append(
        'file',
        new File([activeCandidate.blob], saveFilename, {
          type: activeCandidate.blob.type || 'image/png'
        })
      );
      form.append('kind', 'cover');
      const response = await fetch(`${getApiBaseUrl()}${creatorBase(workspaceId, projectId)}/library/uploads`, {
        method: 'POST',
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'idempotency-key': crypto.randomUUID()
        },
        body: form
      });
      if (!response.ok) throw new Error(`保存封面失败（${response.status}）`);
      setCandidates((current) =>
        current.map((item) => (item.id === activeCandidate.id ? { ...item, saved: true } : item))
      );
      setNotice('已保存为作品封面素材，其他平台也可直接复用。');
      await onSaved?.(activeCandidate.url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存封面失败，请稍后重试。');
    } finally {
      setSaving(false);
    }
  }

  function handleDownload() {
    if (!displayUrl) return;
    const anchor = document.createElement('a');
    anchor.href = displayUrl;
    anchor.download = activeCandidate?.filename ?? `cover-${platform ?? 'main'}-${ratio.replace(':', 'x')}.png`;
    anchor.click();
  }

  return (
    <div className="cw-cover-studio">
      <div className="cw-cover-studio__header">
        <strong>AI 封面生成</strong>
        <span className="cw-cover-studio__subtitle">同作品所有平台共享已生成封面，支持 4:5 / 9:16 / 16:9</span>
      </div>

      <div className="cw-cover-studio__grid">
        <div className="cw-cover-studio__preview" data-has-image={displayUrl ? 'true' : undefined} data-ratio={ratio}>
          {displayUrl ? (
            <button
              aria-label="点击放大查看完整封面"
              className="cw-cover-studio__preview-btn"
              onClick={() => setLightboxOpen(true)}
              title="点击放大查看完整封面"
              type="button"
            >
              <img alt={`${ratio} 封面预览`} src={displayUrl} />
              <span className="cw-cover-studio__zoom-hint">
                <Maximize2 aria-hidden="true" />
                <span>点击放大</span>
              </span>
            </button>
          ) : (
            <div className="cw-cover-studio__empty">
              <ImageIcon aria-hidden="true" />
              <strong>{loadingExisting ? '正在加载已有封面…' : '尚未生成封面'}</strong>
              <small>选择画幅比例与风格，点击「AI 生成封面」</small>
            </div>
          )}
        </div>

        <div className="cw-cover-studio__controls">
          <div className="cw-cover-studio__row">
            <span>画幅比例</span>
            <div className="cw-asset-filters">
              {COVER_RATIOS.map((entry) => (
                <button
                  key={entry.ratio}
                  type="button"
                  aria-pressed={ratio === entry.ratio}
                  title={entry.hint}
                  className={ratio === entry.ratio ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
                  onClick={() => selectRatio(entry.ratio)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cw-cover-studio__row">
            <span>人物封面流派（4 大流派 × 16 套杂志/Zine 配方）</span>
            <div className="cw-asset-filters">
              {COVER_GENRES.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={genre === entry.id}
                  title={entry.hint}
                  className={genre === entry.id ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
                  onClick={() => selectGenre(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cw-cover-studio__row">
            <span>选择配方</span>
            <div className="cw-asset-filters">
              {COVER_PROMPT_PRESETS.filter((item) => item.genre === genre).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={preset === item.id}
                  title={item.shortDesc}
                  className={preset === item.id ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
                  onClick={() => selectPreset(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {portraitAssets.length > 0 ? (
            <div className="cw-cover-studio__row">
              <WorkspaceAssetPicker
                workspaceId={workspaceId}
                kind="image"
                label="出镜人物 / 定妆照（选中即锁定本人身份生成无字摄影底图）"
                emptyLabel="取消选择"
                assets={portraitAssets}
                value={referenceImageVersionId}
                onChange={setReferenceImageVersionId}
              />
            </div>
          ) : null}

          <div className="cw-cover-studio__row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={enableTypography}
                onChange={(event) => setEnableTypography(event.target.checked)}
              />
              <span>叠加代码矢量排版（100% 零乱码，支持改字/换版式 0 成本实时重合成）</span>
            </label>
            {enableTypography ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginTop: 8 }}>
                <input
                  className="ms-input"
                  placeholder="刊头 / 大字（如 AURA / FOCUS）"
                  value={mastheadText}
                  onChange={(event) => setMastheadText(event.target.value)}
                />
                <input
                  className="ms-input"
                  placeholder="主标题（如 时尚画报 / ART AND STYLE）"
                  value={headlineText}
                  onChange={(event) => setHeadlineText(event.target.value)}
                />
                <input
                  className="ms-input"
                  placeholder="副标题 / 氛围短句"
                  value={sublineText}
                  onChange={(event) => setSublineText(event.target.value)}
                />
                <input
                  className="ms-input"
                  placeholder="期号角标（如 NO.99 / 2026）"
                  value={issueText}
                  onChange={(event) => setIssueText(event.target.value)}
                />
              </div>
            ) : null}
          </div>

          <label className="cw-release-kit__field">
            <span className="cw-cover-studio__prompt-head">
              <span>生图提示词（可直接微调）</span>
              {promptDirty ? (
                <button className="ms-release-copy-btn" onClick={resetPrompt} type="button">
                  <RotateCcw aria-hidden="true" />
                  <span>重置默认</span>
                </button>
              ) : null}
            </span>
            <textarea
              className="ms-textarea"
              rows={2}
              value={prompt}
              onChange={(event) => {
                setPrompt(event.target.value);
                setPromptDirty(true);
              }}
            />
          </label>

          <div className="cw-cover-studio__actions">
            <Button size="sm" variant="primary" isLoading={generating} disabled={!prompt.trim()} onClick={() => void handleGenerate()}>
              <Sparkles size={14} aria-hidden="true" />
              {generating ? '正在生成…' : activeCandidate ? '再生成一张' : 'AI 生成封面'}
            </Button>
            {activeCandidate ? (
              <Button size="sm" variant="secondary" isLoading={compositing} onClick={() => void handleRecompositeCurrent()}>
                <RotateCcw size={14} aria-hidden="true" />
                实时重排版
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" isLoading={saving} disabled={!activeCandidate} onClick={() => void handleSave()}>
              {activeCandidate?.saved ? <Check size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
              {activeCandidate?.saved ? '重新设为当前封面' : '保存为作品封面'}
            </Button>
            {displayUrl ? (
              <Button size="sm" variant="ghost" onClick={handleDownload}>
                <Download size={14} aria-hidden="true" />
                下载
              </Button>
            ) : null}
          </div>

          {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
          {notice ? <p className="ms-release-notice" role="status">{notice}</p> : null}
        </div>
      </div>

      {candidates.length > 0 ? (
        <div className="cw-cover-studio__history">
          <div className="cw-cover-studio__history-head">
            <span>{`本作品已有封面（${candidates.length} 张，跨平台可直接复用）`}</span>
            {activeCandidate ? (
              <button className="ms-release-copy-btn" onClick={() => setLightboxOpen(true)} type="button">
                放大当前选中
              </button>
            ) : null}
          </div>
          <div className="cw-cover-studio__thumb-strip">
            {candidates.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className="cw-cover-studio__thumb-card"
                data-selected={item.id === activeCandidate?.id ? 'true' : undefined}
                onClick={() => setSelectedId(item.id)}
              >
                <img src={item.url} alt={`作品封面候选 ${idx + 1}`} />
                <small>
                  {item.preset ? presetLabel(item.preset) : item.saved ? '已保存封面' : '已生成'}
                  {item.ratio ? ` · ${item.ratio}` : ''}
                </small>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {lightboxOpen && displayUrl ? (
        <div
          aria-label="封面大图预览"
          aria-modal="true"
          className="cw-cover-lightbox"
          onClick={() => setLightboxOpen(false)}
          role="dialog"
        >
          <div className="cw-cover-lightbox__dialog" onClick={(event) => event.stopPropagation()}>
            <header className="cw-cover-lightbox__bar">
              <strong>
                {activeCandidate
                  ? `${activeCandidate.preset ? presetLabel(activeCandidate.preset) : '作品封面'}${activeCandidate.ratio ? ` · ${activeCandidate.ratio}` : ''}`
                  : `${ratio} 封面预览`}
              </strong>
              <div className="ms-row-actions">
                {activeCandidate ? (
                  <Button size="sm" variant="primary" isLoading={saving} onClick={() => void handleSave()}>
                    <Save size={14} aria-hidden="true" />
                    保存为作品封面
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" onClick={handleDownload}>
                  <Download size={14} aria-hidden="true" />
                  下载原图
                </Button>
                <button
                  aria-label="关闭大图预览"
                  className="cw-cover-lightbox__close"
                  onClick={() => setLightboxOpen(false)}
                  type="button"
                >
                  <X aria-hidden="true" />
                </button>
              </div>
            </header>
            <div className="cw-cover-lightbox__stage">
              <img alt="封面完整大图" src={displayUrl} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
