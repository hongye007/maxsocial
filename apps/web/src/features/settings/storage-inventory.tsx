'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ExternalLink, HardDrive, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api/client';
import { Badge, Button, Skeleton } from '../../ui/primitives';
import { useSetupCopy } from './provider-setup-guide';

type Availability = 'present' | 'missing' | 'unavailable' | 'unchecked';
type Inventory = {
  counts: { total: number; active: number; archived: number };
  registered: { objects: number; bytes: number };
  projects: Array<{ id: string; title: string; status: string }>;
  pageSize: number;
  project: {
    id: string; title: string; files: number; versions: number; references: number; legacyAssetRecords: number;
    rows: Array<{
      id: string; role: string; ordinal: number; filename: string; byteSize: number;
      isHead: boolean; fileState: string; availability: Availability;
    }>;
  } | null;
};

export function StorageInventory({ endpoint }: { endpoint: string }) {
  const copy = useSetupCopy();
  const [page, setPage] = useState(1);
  const [filePage, setFilePage] = useState(1);
  const [projectId, setProjectId] = useState('');
  const [data, setData] = useState<Inventory>();
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setPending(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), filePage: String(filePage) });
    if (projectId) params.set('projectId', projectId);
    void apiRequest<Inventory>(`${endpoint}?${params}`, { timeoutMs: 10000 })
      .then(value => { if (active) setData(value); })
      .catch((failure: Error) => { if (active) setError(failure.message); })
      .finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [endpoint, page, projectId, filePage, refresh]);

  function select(id: string) { setProjectId(id); setFilePage(1); }
  const project = data?.project;
  const statuses: Record<Availability, { label: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }> = {
    present: { label: copy('本机可定位', 'On disk'), tone: 'success' },
    missing: { label: copy('托管目录缺失', 'Missing'), tone: 'danger' },
    unavailable: { label: copy('暂无法核查', 'Unavailable'), tone: 'warning' },
    unchecked: { label: copy('仅登记记录', 'Registered'), tone: 'neutral' }
  };

  return (
    <section className="ms-storage-card" aria-busy={pending}>
      <header className="ms-storage-card__head">
        <div className="ms-storage-card__title">
          <span className="ms-storage-card__icon"><HardDrive size={16} aria-hidden="true" /></span>
          <div>
            <h2>{copy('空间盘点', 'Storage inventory')}</h2>
            <p>{copy('按项目引用核对本机托管文件与体积，便于排查缺失或大文件占用。', 'Inspect project file references, disk availability, and registered sizes.')}</p>
          </div>
        </div>
        <div className="ms-storage-actions">
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => setRefresh(value => value + 1)}>
            <RefreshCw size={13} aria-hidden="true" />
            <span>{copy('刷新盘点', 'Refresh')}</span>
          </Button>
        </div>
      </header>

      {error ? <p role="alert" className="ms-inline-error">{error}</p> : null}
      {pending && !data ? <Skeleton /> : null}

      {data ? (
        <div className="ms-storage-inventory-body">
          <div className="ms-storage-stats">
            <div className="ms-storage-stat">
              <span>{copy('项目总数', 'Projects')}</span>
              <strong>{data.counts.total}</strong>
            </div>
            <div className="ms-storage-stat">
              <span>{copy('活跃项目', 'Active')}</span>
              <strong>{data.counts.active}</strong>
            </div>
            <div className="ms-storage-stat">
              <span>{copy('已归档', 'Archived')}</span>
              <strong>{data.counts.archived}</strong>
            </div>
            <div className="ms-storage-stat">
              <span>{copy('已登记托管文件', 'Managed files')}</span>
              <strong>{data.registered.objects} <small>· {formatBytes(data.registered.bytes)}</small></strong>
            </div>
          </div>

          <div className="ms-storage-project-picker">
            <label className="ms-field">
              <span className="ms-field__label">{copy('查看指定项目的文件引用', 'Inspect project file references')}</span>
              <select className="ms-input" disabled={pending} value={projectId} onChange={event => select(event.target.value)}>
                <option value="">{copy('选择一个项目查看文件明细…', 'Select a project to inspect files…')}</option>
                {data.projects.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.title}{item.status === 'archived' ? copy(' · 已归档', ' · Archived') : ''}
                  </option>
                ))}
              </select>
            </label>
            {data.counts.total > data.pageSize ? (
              <div className="ms-storage-actions">
                <Button size="sm" variant="secondary" disabled={pending || page === 1} onClick={() => { select(''); setPage(page - 1); }}>
                  {copy('上一页', 'Prev')}
                </Button>
                <Button size="sm" variant="secondary" disabled={pending || page * data.pageSize >= data.counts.total} onClick={() => { select(''); setPage(page + 1); }}>
                  {copy('下一页', 'Next')}
                </Button>
              </div>
            ) : null}
          </div>

          {project?.id === projectId ? (
            <div className="ms-storage-project-detail">
              <div className="ms-storage-project-detail__head">
                <div>
                  <h3>{project.title}</h3>
                  <p>
                    {copy('文件', 'Files')} {project.files} · {copy('版本', 'Versions')} {project.versions} · {copy('引用', 'Refs')} {project.references}
                    {project.legacyAssetRecords > 0 ? copy(` · 兼容记录 ${project.legacyAssetRecords}`, ` · Legacy ${project.legacyAssetRecords}`) : ''}
                  </p>
                </div>
                <Link href={`/projects?projectId=${encodeURIComponent(project.id)}`}>
                  <Button size="sm" variant="ghost">
                    <ExternalLink size={13} aria-hidden="true" />
                    <span>{copy('打开项目', 'Open project')}</span>
                  </Button>
                </Link>
              </div>

              {project.rows.length ? (
                <div className="ms-storage-table-wrap">
                  <table className="ms-storage-table">
                    <thead>
                      <tr>
                        <th>{copy('文件名', 'Filename')}</th>
                        <th>{copy('角色 / 版本', 'Role / Ver')}</th>
                        <th>{copy('大小', 'Size')}</th>
                        <th>{copy('磁盘状态', 'Status')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {project.rows.map(row => {
                        const st = statuses[row.availability];
                        return (
                          <tr key={row.id}>
                            <td>
                              <strong className="ms-storage-filename" title={row.filename}>{row.filename}</strong>
                              {row.isHead ? <Badge tone="info">{copy('最新', 'Head')}</Badge> : null}
                              {row.fileState === 'archived' ? <Badge tone="neutral">{copy('已归档', 'Archived')}</Badge> : null}
                            </td>
                            <td>{row.role} · v{row.ordinal}</td>
                            <td>{formatBytes(row.byteSize)}</td>
                            <td><Badge tone={st.tone}>{st.label}</Badge></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="ms-storage-hint">{copy('该项目暂无已登记的文件引用。', 'No registered file references for this project.')}</p>
              )}

              {project.references > data.pageSize ? (
                <div className="ms-storage-actions">
                  <Button size="sm" variant="secondary" disabled={pending || filePage === 1} onClick={() => setFilePage(filePage - 1)}>
                    {copy('上一页引用', 'Previous')}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={pending || filePage * data.pageSize >= project.references} onClick={() => setFilePage(filePage + 1)}>
                    {copy('下一页引用', 'Next')}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
}
