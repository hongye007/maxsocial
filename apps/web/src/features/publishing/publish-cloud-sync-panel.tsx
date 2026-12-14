'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Cloud, CloudDownload, CloudUpload, RefreshCw, Trash2 } from 'lucide-react';
import { apiRequest, getCurrentUser, getStoredWorkspaceId } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Button, Select, Skeleton } from '../../ui/primitives';

type CloudSyncStatus = {
  cloudConfigured: boolean;
  cloudProvider: string | null;
  cloudBucket: string | null;
  counts: {
    assetsTotal: number;
    assetsSynced: number;
    assetsLocalPresent: number;
    assetsCloudOnly: number;
    assetsUnsyncedLocal: number;
    localBytes: number;
    syncedBytes: number;
    packages: number;
    jobs: number;
    customChannels: number;
  };
  remoteLatest: { snapshotKey: string; createdAt?: string; manifestSha256?: string } | null;
  remoteSnapshots: Array<{ key: string; size: number; lastModified?: string }>;
  recentSnapshots: Array<{
    id: string;
    provider: string;
    bucket: string;
    snapshotKey: string;
    manifestSha256: string;
    packageCount: number;
    jobCount: number;
    assetCount: number;
    customChannelCount: number;
    totalBytes: number;
    createdAt: string;
  }>;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PublishCloudSyncPanel({ workspaceId: propWorkspaceId }: { workspaceId?: string }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const [workspaceId, setWorkspaceId] = useState(propWorkspaceId ?? '');
  const [status, setStatus] = useState<CloudSyncStatus | null>(null);
  const [selectedSnapshotKey, setSelectedSnapshotKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (propWorkspaceId) {
      setWorkspaceId(propWorkspaceId);
      return;
    }
    let active = true;
    void getCurrentUser().then((profile) => {
      if (!active) return;
      const stored = getStoredWorkspaceId();
      const ws = profile.workspaces.find((w) => w.id === stored)?.id ?? profile.workspaces[0]?.id ?? '';
      setWorkspaceId(ws);
    }).catch((err) => {
      if (active) setError(err instanceof Error ? err.message : String(err));
    });
    return () => { active = false; };
  }, [propWorkspaceId]);

  const loadStatus = useCallback(async (wsId: string) => {
    if (!wsId) return;
    setError('');
    try {
      const data = await apiRequest<CloudSyncStatus>(`/workspaces/${wsId}/publishing/cloud-sync/status`);
      setStatus(data);
      if (data.remoteLatest?.snapshotKey && !selectedSnapshotKey) {
        setSelectedSnapshotKey(data.remoteLatest.snapshotKey);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [selectedSnapshotKey]);

  useEffect(() => {
    if (workspaceId) void loadStatus(workspaceId);
  }, [workspaceId, loadStatus]);

  async function runAction(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (workspaceId) await loadStatus(workspaceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function handlePush() {
    if (!workspaceId) return;
    void runAction(async () => {
      const res = await apiRequest<{
        snapshotId: string;
        uploadedAssets: number;
        packageCount: number;
        jobCount: number;
        customChannelCount: number;
      }>(`/workspaces/${workspaceId}/publishing/cloud-sync/push`, {
        method: 'POST',
        timeoutMs: 120_000
      });
      setNotice(
        zh
          ? `已同步到云端：上传 ${res.uploadedAssets} 个新素材，备份 ${res.packageCount} 个发布包、${res.jobCount} 条任务、${res.customChannelCount} 个自定义渠道。`
          : `Synced to cloud: uploaded ${res.uploadedAssets} assets, backed up ${res.packageCount} packages, ${res.jobCount} jobs, ${res.customChannelCount} custom channels.`
      );
    });
  }

  function handleClearLocal() {
    if (!workspaceId) return;
    const ok = window.confirm(
      zh
        ? '仅清理已确认同步至云端的本地素材缓存（未同步素材将受保护不会被删除）。清理后可随时从云端按需恢复。确认继续？'
        : 'Only local asset files verified in cloud storage will be removed (unsynced files remain protected). Continue?'
    );
    if (!ok) return;
    void runAction(async () => {
      const res = await apiRequest<{ clearedCount: number; freedBytes: number; protectedCount: number }>(
        `/workspaces/${workspaceId}/publishing/cloud-sync/clear-local`,
        {
          method: 'POST',
          body: { confirmation: 'CONFIRM_CLEAR_LOCAL_CACHE' }
        }
      );
      setNotice(
        zh
          ? `本地清理完成：已释放 ${res.clearedCount} 个文件（${formatBytes(res.freedBytes)}），受保护未清理 ${res.protectedCount} 个。`
          : `Local cleanup done: cleared ${res.clearedCount} files (${formatBytes(res.freedBytes)}), protected ${res.protectedCount}.`
      );
    });
  }

  function handleRestore() {
    if (!workspaceId) return;
    const ok = window.confirm(
      zh
        ? '将从云端快照校验 SHA-256 并恢复自定义渠道、草稿、发布包、发布记录及缺失的本地素材文件。确认恢复？'
        : 'Restore custom channels, drafts, publish packages, jobs, and missing local assets from the verified cloud snapshot?'
    );
    if (!ok) return;
    void runAction(async () => {
      const res = await apiRequest<{
        restoredBinaries: number;
        packagesRestored: number;
        jobsRestored: number;
        customChannelsRestored: number;
        assetsRestored: number;
      }>(`/workspaces/${workspaceId}/publishing/cloud-sync/restore`, {
        method: 'POST',
        body: {
          confirmation: 'CONFIRM_CLOUD_RESTORE',
          ...(selectedSnapshotKey ? { snapshotKey: selectedSnapshotKey } : {})
        },
        timeoutMs: 120_000
      });
      setNotice(
        zh
          ? `云端恢复成功：恢复 ${res.restoredBinaries} 个媒体文件、${res.packagesRestored} 个发布包、${res.jobsRestored} 条发布任务、${res.customChannelsRestored} 个自定义渠道。`
          : `Restored from cloud: ${res.restoredBinaries} binaries, ${res.packagesRestored} packages, ${res.jobsRestored} jobs, ${res.customChannelsRestored} custom channels.`
      );
    });
  }

  if (!status && !error) return <Skeleton />;

  return (
    <section className="ms-storage-card ms-cloud-sync">
      <header className="ms-storage-card__head">
        <div className="ms-storage-card__title">
          <span className="ms-storage-card__icon"><Cloud size={16} aria-hidden="true" /></span>
          <div>
            <div className="ms-storage-card__title-row">
              <h2>{zh ? '发布云端同步与恢复' : 'Publishing Cloud Sync & Restore'}</h2>
              {status ? (
                <Badge tone={status.cloudConfigured ? 'success' : 'warning'}>
                  {status.cloudConfigured
                    ? `${(status.cloudProvider ?? 'S3').toUpperCase()} · ${status.cloudBucket}`
                    : zh ? '待配置云端存储' : 'Not configured'}
                </Badge>
              ) : null}
            </div>
            <p>
              {zh
                ? '将发布素材、草稿、发布包、回执及自定义渠道同步到云端对象存储；清理本地缓存或换机后可按 SHA-256 校验完整恢复。'
                : 'Sync publishing assets, drafts, packages, receipts, and custom channels to cloud storage for safe cleanup and SHA-256 verified recovery.'}
            </p>
          </div>
        </div>
        <div className="ms-storage-actions">
          <Button size="sm" variant="secondary" disabled={busy || !workspaceId} onClick={() => void loadStatus(workspaceId)}>
            <RefreshCw size={13} aria-hidden="true" />
            <span>{zh ? '刷新状态' : 'Refresh'}</span>
          </Button>
          <Button size="sm" variant="primary" disabled={busy || !status?.cloudConfigured} onClick={handlePush}>
            <CloudUpload size={13} aria-hidden="true" />
            <span>{zh ? '立即同步到云端' : 'Sync now'}</span>
          </Button>
        </div>
      </header>

      {error ? <p role="alert" className="ms-inline-error">{error}</p> : null}
      {notice ? (
        <p role="status" className="ms-storage-notice">
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      ) : null}

      {status ? (
        <div className="ms-cloud-sync__body">
          <div className="ms-storage-stats">
            <div className="ms-storage-stat">
              <span>{zh ? '素材已上云' : 'Assets synced'}</span>
              <strong>
                {status.counts.assetsSynced}/{status.counts.assetsTotal}
                <small> · {formatBytes(status.counts.syncedBytes)}</small>
              </strong>
            </div>
            <div className="ms-storage-stat">
              <span>{zh ? '发布包 / 任务' : 'Packages / Jobs'}</span>
              <strong>{status.counts.packages} / {status.counts.jobs}</strong>
            </div>
            <div className="ms-storage-stat">
              <span>{zh ? '自定义渠道' : 'Custom channels'}</span>
              <strong>{status.counts.customChannels}</strong>
            </div>
            <div className="ms-storage-stat">
              <span>{zh ? '本机缓存状态' : 'Local cache'}</span>
              <strong>
                {status.counts.assetsUnsyncedLocal > 0
                  ? (zh ? `${status.counts.assetsUnsyncedLocal} 项待同步` : `${status.counts.assetsUnsyncedLocal} unsynced`)
                  : status.counts.assetsCloudOnly > 0
                    ? (zh ? `已释放 ${status.counts.assetsCloudOnly} 项` : `${status.counts.assetsCloudOnly} cloud-only`)
                    : (zh ? '全部已同步' : 'All synced')}
              </strong>
            </div>
          </div>

          <div className="ms-cloud-sync__restore-row">
            <div className="ms-cloud-sync__select">
              <Select
                label={zh ? '云端恢复快照' : 'Cloud snapshot to restore'}
                value={selectedSnapshotKey}
                disabled={busy || !status.cloudConfigured}
                onChange={(e) => setSelectedSnapshotKey(e.target.value)}
              >
                <option value="">
                  {status.remoteLatest
                    ? (zh ? `最新快照 (${status.remoteLatest.createdAt ?? 'latest'})` : `Latest (${status.remoteLatest.createdAt ?? 'latest'})`)
                    : (zh ? '暂无云端快照' : 'No cloud snapshot yet')}
                </option>
                {status.remoteSnapshots.map((snap) => (
                  <option key={snap.key} value={snap.key}>
                    {snap.key.split('/').pop()} ({formatBytes(snap.size)})
                  </option>
                ))}
              </Select>
            </div>
            <div className="ms-storage-actions">
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !status.cloudConfigured || !status.remoteLatest}
                onClick={handleRestore}
              >
                <CloudDownload size={13} aria-hidden="true" />
                <span>{zh ? '从云端恢复' : 'Restore'}</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !status.cloudConfigured || status.counts.assetsSynced === 0}
                onClick={handleClearLocal}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>{zh ? '清理本地缓存' : 'Clear cache'}</span>
              </Button>
            </div>
          </div>

          {status.recentSnapshots.length > 0 ? (
            <div className="ms-cloud-sync__snapshots">
              <h3>{zh ? '最近云端快照' : 'Recent snapshots'}</h3>
              <div className="ms-storage-table-wrap">
                <table className="ms-storage-table">
                  <thead>
                    <tr>
                      <th>{zh ? '时间' : 'Time'}</th>
                      <th>{zh ? '存储桶' : 'Bucket'}</th>
                      <th>{zh ? '内容统计' : 'Summary'}</th>
                      <th>{zh ? 'SHA-256' : 'SHA-256'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.recentSnapshots.map((item) => (
                      <tr key={item.id}>
                        <td>{new Date(item.createdAt).toLocaleString()}</td>
                        <td>{item.provider.toUpperCase()} / {item.bucket}</td>
                        <td>
                          {zh
                            ? `${item.packageCount} 包 · ${item.jobCount} 任务 · ${item.assetCount} 素材 · ${item.customChannelCount} 渠道`
                            : `${item.packageCount} pkgs · ${item.jobCount} jobs · ${item.assetCount} assets · ${item.customChannelCount} channels`}
                        </td>
                        <td><code>{item.manifestSha256.slice(0, 12)}</code></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
