'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  Loader2,
  Play,
  Power,
  RefreshCw,
  Server,
  Sparkles,
  Square,
  Star,
  Terminal,
  XCircle,
  Zap
} from 'lucide-react';
import { apiRequest } from '../../lib/api/client';
import { Badge, Button, Input, Panel, Skeleton } from '../../ui/primitives';
import { useSetupCopy } from './provider-setup-guide';

type GpuProviderId = 'colab' | 'compshare' | 'custom';
type ColabGpuType = 'G4' | 'A100' | 'H100';

interface GpuProviderEntry {
  id: GpuProviderId;
  workerUrl: string;
  comfyUrl: string;
  effectiveComfyUrl: string;
  hasApiKey: boolean;
  configured: boolean;
  source: 'workspace' | 'legacy' | 'env' | 'none';
  colabSessionName: string;
  colabGpu: ColabGpuType;
  hasTunnelToken: boolean;
  driveAuthTimeoutSec: number;
  compshareInstanceId: string;
  hasCompshareCredentials: boolean;
}

interface GpuSettingsResponse {
  defaultProvider: GpuProviderId;
  providers: Record<GpuProviderId, GpuProviderEntry>;
}

interface GpuTestResponse {
  providerId: GpuProviderId;
  ok: boolean;
  worker: {
    configured: boolean;
    ok: boolean;
    url: string;
    gpu?: string;
    comfyReady?: boolean;
    hyperswapReady?: boolean;
    queueDepth?: number;
    error?: string;
  };
  comfy: {
    configured: boolean;
    ok: boolean;
    url: string;
    version?: string;
    deviceName?: string;
    vramTotalGb?: number;
    qwenAnchorReady?: boolean;
    error?: string;
  };
}

interface ColabStatusResponse {
  cliAvailable: boolean;
  deployScriptReady: boolean;
  sessionName: string;
  gpu: ColabGpuType;
  sessionOnline: boolean;
  balance: string | null;
  usageRate: string | null;
  activeAssignments: number | null;
  sessions: string[];
  statusError: string | null;
  operation: {
    phase: 'idle' | 'sniping' | 'provisioning' | 'authorizing_drive' | 'bootstrapping' | 'running' | 'failed' | 'cancelled';
    active: boolean;
    gpu: ColabGpuType | null;
    sessionName: string | null;
    snipeMode: boolean;
    attempt: number;
    maxAttempts: number;
    driveAuthUrl: string | null;
    startedAt: string | null;
    updatedAt: string | null;
    error: string | null;
    logs: string[];
  };
}

interface CompshareInstanceInfo {
  id: string;
  name: string;
  state: string;
  gpu: string;
  region: string;
  zone: string;
}

interface CompshareStatusResponse {
  configured: boolean;
  instanceId: string;
  instances: CompshareInstanceInfo[];
  current: CompshareInstanceInfo | null;
  error: string | null;
}

const PROVIDERS: Array<{
  id: GpuProviderId;
  zh: string;
  en: string;
  descZh: string;
  descEn: string;
  workerPlaceholder: string;
  comfyPlaceholderZh: string;
  comfyPlaceholderEn: string;
}> = [
  {
    id: 'colab',
    zh: 'Google Colab',
    en: 'Google Colab',
    descZh: 'G4 / A100 + Drive 权重持久化 + Cloudflare 固定隧道域名',
    descEn: 'G4 / A100 + persistent Drive weights + Cloudflare Tunnel',
    workerPlaceholder: 'https://colab-worker.example.com',
    comfyPlaceholderZh: 'https://colab-comfy.example.com（留空可由 colab-worker 自动推导）',
    comfyPlaceholderEn: 'https://colab-comfy.example.com (auto-derived if empty)'
  },
  {
    id: 'compshare',
    zh: '优云智算 (CompShare)',
    en: 'CompShare GPU Pod',
    descZh: 'RTX 5090 / 4090 实例，填 8190 地址自动推导 8188 ComfyUI',
    descEn: 'RTX 5090 / 4090 pod; 8188 ComfyUI auto-derived from 8190 URL',
    workerPlaceholder: 'https://8190-cpod-xxx.pod.compshare.cn',
    comfyPlaceholderZh: '留空自动由 8190 地址推导 8188 ComfyUI',
    comfyPlaceholderEn: 'Leave blank to auto-derive 8188 from 8190 URL'
  },
  {
    id: 'custom',
    zh: '自建 / 第三方节点',
    en: 'Self-hosted / Custom',
    descZh: '任意运行 common-workflow Worker (8190) 与 ComfyUI (8188) 的机器',
    descEn: 'Any host running common-workflow Worker (8190) and ComfyUI (8188)',
    workerPlaceholder: 'http://your-gpu-host:8190',
    comfyPlaceholderZh: 'http://your-gpu-host:8188（留空自动推导）',
    comfyPlaceholderEn: 'http://your-gpu-host:8188 (auto-derived if empty)'
  }
];

const COLAB_GPUS: Array<{ id: ColabGpuType; label: string }> = [
  { id: 'G4', label: 'G4 (RTX PRO 6000 Blackwell · 96G)' },
  { id: 'A100', label: 'A100 High-RAM (40G/80G · 83G RAM)' },
  { id: 'H100', label: 'H100 (80G VRAM)' }
];

type ColabActionType = 'start' | 'snipe' | 'cancel' | 'stop' | 'confirm-drive' | 'refresh';

function formatElapsed(startedAt: string | null | undefined, nowMs: number): string {
  if (!startedAt) return '00:00';
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) return '00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function filterDisplayLogs(logs: string[]): string[] {
  return logs.filter((line) => {
    const trimmed = line.trim();
    if (!trimmed) return false;
    if (/^[╭╰│]/.test(trimmed)) return false;
    if (/^\/root\/\.local\/share\/uv\/tools\//.test(trimmed)) return false;
    return true;
  });
}

export function GpuSettings({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const copy = useSetupCopy();
  const endpoint = `/workspaces/${workspaceId}/gpu-settings`;

  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<GpuSettingsResponse | null>(null);
  const [selectedId, setSelectedId] = useState<GpuProviderId>('colab');
  const [workerUrl, setWorkerUrl] = useState('');
  const [comfyUrl, setComfyUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);

  // Colab specific config
  const [colabSessionName, setColabSessionName] = useState('maxsocial-g4');
  const [colabGpu, setColabGpu] = useState<ColabGpuType>('G4');
  const [tunnelToken, setTunnelToken] = useState('');
  const [clearTunnelToken, setClearTunnelToken] = useState(false);
  const [driveAuthTimeoutSec, setDriveAuthTimeoutSec] = useState('180');

  // CompShare specific config
  const [compshareInstanceId, setCompshareInstanceId] = useState('');
  const [compsharePublicKey, setCompsharePublicKey] = useState('');
  const [compsharePrivateKey, setCompsharePrivateKey] = useState('');
  const [clearCompshareCredentials, setClearCompshareCredentials] = useState(false);

  // Lifecycle states
  const [colabStatus, setColabStatus] = useState<ColabStatusResponse | null>(null);
  const [colabActionLoading, setColabActionLoading] = useState<ColabActionType | null>(null);
  const [colabFeedback, setColabFeedback] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [colabLogOpen, setColabLogOpen] = useState(true);
  const [colabLogTall, setColabLogTall] = useState(false);
  const [colabLogCopied, setColabLogCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const colabLogRef = useRef<HTMLPreElement | null>(null);
  const [csStatus, setCsStatus] = useState<CompshareStatusResponse | null>(null);
  const [csBusy, setCsBusy] = useState<'start' | 'stop' | null>(null);
  const [csRefreshing, setCsRefreshing] = useState(false);
  const [csPending, setCsPending] = useState<{ action: 'start' | 'stop'; instanceId: string; startedAt: number } | null>(null);
  const [csFeedback, setCsFeedback] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(null);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<GpuTestResponse | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  function syncDraftFromProvider(data: GpuSettingsResponse, id: GpuProviderId) {
    const entry = data.providers[id];
    setWorkerUrl(entry?.workerUrl ?? '');
    setComfyUrl(entry?.comfyUrl ?? '');
    setApiKey('');
    setClearApiKey(false);
    setColabSessionName(entry?.colabSessionName || 'maxsocial-g4');
    setColabGpu(entry?.colabGpu || 'G4');
    setTunnelToken('');
    setClearTunnelToken(false);
    setDriveAuthTimeoutSec(String(entry?.driveAuthTimeoutSec ?? 180));
    setCompshareInstanceId(entry?.compshareInstanceId ?? '');
    setCompsharePublicKey('');
    setCompsharePrivateKey('');
    setClearCompshareCredentials(false);
    setNotice('');
    setError('');
  }

  const refreshColabStatus = useCallback(async (showSpinner = false) => {
    if (!canManage) return;
    if (showSpinner) setColabActionLoading('refresh');
    try {
      const res = await apiRequest<ColabStatusResponse>(`${endpoint}/colab/status`);
      setColabStatus(res);
    } catch {
      // ignore background poll errors
    } finally {
      if (showSpinner) setColabActionLoading((cur) => (cur === 'refresh' ? null : cur));
    }
  }, [canManage, endpoint]);

  const refreshCompshareStatus = useCallback(async (showSpinner = false) => {
    if (!canManage) return null;
    if (showSpinner) setCsRefreshing(true);
    try {
      const res = await apiRequest<CompshareStatusResponse>(`${endpoint}/compshare/status`);
      setCsStatus(res);
      return res;
    } catch {
      return null;
    } finally {
      if (showSpinner) setCsRefreshing(false);
    }
  }, [canManage, endpoint]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void apiRequest<GpuSettingsResponse>(endpoint)
      .then((res) => {
        if (!active) return;
        setSettings(res);
        setSelectedId(res.defaultProvider);
        syncDraftFromProvider(res, res.defaultProvider);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [endpoint]);

  // Load lifecycle status when switching to Colab or CompShare
  useEffect(() => {
    if (!canManage || loading) return;
    if (selectedId === 'colab') void refreshColabStatus();
    if (selectedId === 'compshare') void refreshCompshareStatus();
  }, [canManage, loading, selectedId, refreshColabStatus, refreshCompshareStatus]);

  // Auto-poll Colab status every 3s while sniping / bootstrapping / authorizing
  useEffect(() => {
    if (selectedId !== 'colab' || !colabStatus?.operation.active) return;
    const pollTimer = setInterval(() => {
      void refreshColabStatus(false);
    }, 3000);
    const tickTimer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(pollTimer);
      clearInterval(tickTimer);
    };
  }, [selectedId, colabStatus?.operation.active, refreshColabStatus]);

  // Resolve currently targeted CompShare instance & detect transitional states
  const activeCsInstance =
    csStatus?.instances?.find((inst) => inst.id === compshareInstanceId.trim()) ??
    csStatus?.current ??
    null;
  const isCsTransitional = Boolean(
    activeCsInstance?.state &&
      /starting|booting|pending|creating|restarting|stopping|shutting|initializing/i.test(activeCsInstance.state)
  );

  // Sync csPending completion / timeout when csStatus updates
  useEffect(() => {
    if (!csPending) return;
    const target =
      csStatus?.instances?.find((inst) => inst.id === csPending.instanceId) ??
      (csStatus?.current?.id === csPending.instanceId ? csStatus.current : null);
    const state = target?.state || '';
    if (csPending.action === 'start' && /running|started/i.test(state)) {
      setCsPending(null);
      setCsFeedback({
        tone: 'success',
        message: copy(
          `实例 ${csPending.instanceId} 已启动就绪（${state}），可以开始使用。`,
          `Instance ${csPending.instanceId} is now ${state} and ready.`
        )
      });
      return;
    }
    if (csPending.action === 'stop' && /stopped|shutdown|terminated|exited/i.test(state)) {
      setCsPending(null);
      setCsFeedback({
        tone: 'success',
        message: copy(
          `实例 ${csPending.instanceId} 已关机（${state}），已停止计费。`,
          `Instance ${csPending.instanceId} is now ${state}.`
        )
      });
      return;
    }
    if (nowMs - csPending.startedAt > 180_000) {
      const actionLabel = csPending.action === 'start' ? copy('开机', 'start') : copy('关机', 'stop');
      setCsPending(null);
      setCsFeedback({
        tone: 'info',
        message: copy(
          `已等待超过 3 分钟，当前状态仍为 ${state || '未知'}，请稍后点击「刷新实例」或在优云控制台查看。`,
          `Waited over 3 minutes for ${actionLabel} (current state: ${state || 'unknown'}). Click Refresh or check CompShare console.`
        )
      });
    }
  }, [csPending, csStatus, nowMs, copy]);

  // Auto-poll CompShare status every 3s while starting / stopping / transitioning
  useEffect(() => {
    if (selectedId !== 'compshare' || (!csPending && !isCsTransitional)) return;
    const pollTimer = setInterval(() => {
      void refreshCompshareStatus(false);
    }, 3000);
    const tickTimer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(pollTimer);
      clearInterval(tickTimer);
    };
  }, [selectedId, csPending, isCsTransitional, refreshCompshareStatus]);

  // Auto-scroll Colab log drawer to bottom when new lines arrive
  useEffect(() => {
    if (!colabLogOpen || !colabLogRef.current) return;
    colabLogRef.current.scrollTop = colabLogRef.current.scrollHeight;
  }, [colabLogOpen, colabStatus?.operation.logs.length]);

  function handleSelectProvider(id: GpuProviderId) {
    setSelectedId(id);
    if (settings) {
      syncDraftFromProvider(settings, id);
    }
    if (testResult && testResult.providerId !== id) {
      setTestResult(null);
    }
  }

  async function handleSave(makeDefault = false) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const timeoutNum = Math.min(600, Math.max(30, Number.parseInt(driveAuthTimeoutSec, 10) || 180));
      const saved = await apiRequest<GpuSettingsResponse>(endpoint, {
        method: 'PATCH',
        body: {
          providerId: selectedId,
          workerUrl: workerUrl.trim(),
          comfyUrl: comfyUrl.trim(),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          clearApiKey,
          makeDefault,
          ...(selectedId === 'colab'
            ? {
                colabSessionName: colabSessionName.trim() || 'maxsocial-g4',
                colabGpu,
                ...(tunnelToken.trim() ? { tunnelToken: tunnelToken.trim() } : {}),
                clearTunnelToken,
                driveAuthTimeoutSec: timeoutNum
              }
            : {}),
          ...(selectedId === 'compshare'
            ? {
                compshareInstanceId: compshareInstanceId.trim(),
                ...(compsharePublicKey.trim() ? { compsharePublicKey: compsharePublicKey.trim() } : {}),
                ...(compsharePrivateKey.trim() ? { compsharePrivateKey: compsharePrivateKey.trim() } : {}),
                clearCompshareCredentials
              }
            : {})
        }
      });
      setSettings(saved);
      syncDraftFromProvider(saved, selectedId);
      setNotice(
        makeDefault
          ? copy('节点配置已保存并设为当前默认算力节点。', 'Node saved and set as active default GPU compute node.')
          : copy('当前节点配置已保存（其他节点配置不受影响）。', 'Node configuration saved (other nodes remain untouched).')
      );
      if (selectedId === 'compshare') void refreshCompshareStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleSetDefaultOnly(id: GpuProviderId) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const saved = await apiRequest<GpuSettingsResponse>(endpoint, {
        method: 'PATCH',
        body: { defaultProvider: id }
      });
      setSettings(saved);
      setNotice(copy('已切换默认 GPU 算力节点。', 'Default GPU compute node switched.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<GpuTestResponse>(`${endpoint}/test`, {
        method: 'POST',
        body: {
          providerId: selectedId,
          workerUrl: workerUrl.trim(),
          comfyUrl: comfyUrl.trim(),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          clearApiKey
        }
      });
      setTestResult(res);
      if (res.ok) {
        setNotice(copy('GPU Worker 与 ComfyUI 双端连接测试通过。', 'GPU Worker and ComfyUI connection test passed.'));
      } else {
        setError(copy('部分或全部端点连接失败，请查看下方检测详情。', 'One or more endpoints failed health checks. See details below.'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  }

  function mergeColabOperation(operation?: ColabStatusResponse['operation']) {
    if (!operation) return;
    setColabStatus((prev) =>
      prev
        ? { ...prev, operation }
        : {
            cliAvailable: true,
            deployScriptReady: true,
            sessionName: colabSessionName.trim() || 'maxsocial-g4',
            gpu: colabGpu,
            sessionOnline: false,
            balance: null,
            usageRate: null,
            activeAssignments: null,
            sessions: [],
            statusError: null,
            operation
          }
    );
  }

  async function handleColabAction(action: 'start' | 'snipe' | 'cancel' | 'stop' | 'confirm-drive') {
    setColabActionLoading(action);
    setColabFeedback(null);
    setError('');
    setNotice('');
    try {
      if (action === 'start' || action === 'snipe') {
        const res = await apiRequest<{ ok: boolean; operation?: ColabStatusResponse['operation'] }>(`${endpoint}/colab/start`, {
          method: 'POST',
          body: { gpu: colabGpu, snipe: action === 'snipe', sessionName: colabSessionName.trim() || 'maxsocial-g4' }
        });
        mergeColabOperation(res.operation);
        setNowMs(Date.now());
        setColabLogOpen(true);
        setColabFeedback({
          tone: 'info',
          message:
            action === 'snipe'
              ? copy(`已开启 ${colabGpu} 自动抢占模式，每 20 秒探测一次余量，抢到后自动部署并打通隧道。`, `Started ${colabGpu} snipe mode.`)
              : copy(`已发起 ${colabGpu} 一键开机与部署任务。`, `Started ${colabGpu} provisioning.`)
        });
      } else if (action === 'cancel') {
        const res = await apiRequest<{ ok: boolean; operation?: ColabStatusResponse['operation'] }>(`${endpoint}/colab/cancel`, { method: 'POST' });
        mergeColabOperation(res.operation);
        setColabFeedback({
          tone: 'info',
          message: copy('已停止当前开机 / 抢占任务。', 'Stopped active Colab operation.')
        });
      } else if (action === 'confirm-drive') {
        const res = await apiRequest<{ ok: boolean; operation?: ColabStatusResponse['operation'] }>(`${endpoint}/colab/drive-auth-confirm`, { method: 'POST' });
        mergeColabOperation(res.operation);
        setColabFeedback({
          tone: 'info',
          message: copy('已通知后端继续挂载 Google Drive。', 'Resuming Google Drive mount.')
        });
      } else if (action === 'stop') {
        await apiRequest(`${endpoint}/colab/stop`, {
          method: 'POST',
          body: { sessionName: colabSessionName.trim() || 'maxsocial-g4' }
        });
        setColabFeedback({
          tone: 'success',
          message: copy('已发出关机指令，Colab 会话已释放止损。', 'Colab session stopped.')
        });
      }
      void refreshColabStatus(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isAlreadyRunning = /already running/i.test(msg);
      setColabFeedback({
        tone: isAlreadyRunning ? 'info' : 'error',
        message: isAlreadyRunning
          ? copy('当前已有开机或抢占任务在后台运行，已为你同步最新进度。', 'A Colab operation is already running; synced latest status.')
          : msg
      });
      void refreshColabStatus(false);
    } finally {
      setColabActionLoading(null);
    }
  }

  async function handleCompshareAction(action: 'start' | 'stop') {
    const targetId = compshareInstanceId.trim() || csStatus?.current?.id || '';
    setCsBusy(action);
    setError('');
    setNotice('');
    setCsFeedback({
      tone: 'info',
      message:
        action === 'start'
          ? copy('正在向优云智算发送开机指令…', 'Sending start command to CompShare…')
          : copy('正在向优云智算发送关机止损指令…', 'Sending stop command to CompShare…')
    });
    try {
      await apiRequest(`${endpoint}/compshare/${action}`, {
        method: 'POST',
        body: { instanceId: targetId || undefined }
      });
      const startedAt = Date.now();
      setNowMs(startedAt);
      if (targetId) {
        setCsPending({ action, instanceId: targetId, startedAt });
      }
      setCsFeedback({
        tone: 'info',
        message:
          action === 'start'
            ? copy('已发送开机指令，正在启动中（约 30–60 秒），系统每 3 秒自动同步最新状态…', 'Start command sent. Booting (30–60s); auto-syncing status every 3s…')
            : copy('已发送关机止损指令，正在关机中，系统每 3 秒自动同步最新状态…', 'Stop command sent. Shutting down; auto-syncing status every 3s…')
      });
      await refreshCompshareStatus(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCsPending(null);
      setCsFeedback({ tone: 'error', message: msg });
      setError(msg);
    } finally {
      setCsBusy(null);
    }
  }

  if (loading || !settings) {
    return (
      <div className="ms-settings-section-stack">
        <Skeleton style={{ height: 150 }} />
        <Skeleton style={{ height: 220 }} />
      </div>
    );
  }

  const currentProvider = settings.providers[selectedId];
  const currentMeta = PROVIDERS.find((p) => p.id === selectedId)!;
  const isDefault = settings.defaultProvider === selectedId;
  const colabOp = colabStatus?.operation;

  return (
    <div className="ms-settings-section-stack" style={{ gap: 20 }}>
      <Panel style={{ padding: 20 }}>
        <div style={{ marginBottom: 14 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 4px' }}>{copy('算力节点列表（各自独立保存）', 'GPU Compute Nodes (Stored Independently)')}</h2>
          <p style={{ fontSize: 13, color: 'var(--ms-text-muted, #6b7280)', margin: 0 }}>
            {copy(
              'Google Colab、优云智算和自建节点各自独立保存地址与密钥，互不覆盖；角色替换与 Qwen 首帧锚点会自动使用标有「默认」的节点。',
              'Each node stores its own URLs and API key independently. Character Swap and Qwen anchor generation use the node marked Default.'
            )}
          </p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {PROVIDERS.map((item) => {
            const entry = settings.providers[item.id];
            const selected = selectedId === item.id;
            const nodeIsDefault = settings.defaultProvider === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectProvider(item.id)}
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: selected ? '1.5px solid var(--ms-accent, #2563eb)' : '1px solid var(--ms-border, #e5e7eb)',
                  background: selected ? 'var(--ms-accent-soft, rgba(37, 99, 235, 0.06))' : 'transparent',
                  cursor: 'pointer'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
                  <strong style={{ fontSize: 13 }}>{copy(item.zh, item.en)}</strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {nodeIsDefault ? <Badge tone="info">{copy('默认', 'Default')}</Badge> : null}
                    <Badge tone={entry.configured ? 'success' : 'neutral'}>
                      {entry.configured ? copy('已配置', 'Configured') : copy('未配置', 'Empty')}
                    </Badge>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--ms-text-muted, #6b7280)', lineHeight: 1.45 }}>
                  {entry.workerUrl ? <code style={{ wordBreak: 'break-all' }}>{entry.workerUrl}</code> : copy(item.descZh, item.descEn)}
                </div>
              </button>
            );
          })}
        </div>
      </Panel>

      {/* Colab Lifecycle Console */}
      {selectedId === 'colab' && canManage ? (() => {
        const isOpActive = Boolean(colabOp?.active);
        const isOnline = Boolean(colabStatus?.sessionOnline);
        const busyAny = colabActionLoading !== null;
        const displayLogs = colabOp ? filterDisplayLogs(colabOp.logs) : [];
        const latestLogLine = displayLogs.length > 0 ? displayLogs[displayLogs.length - 1] : null;
        const is503Error = Boolean(
          (colabOp?.error && /503|Service Unavailable|暂无/i.test(colabOp.error)) ||
          (latestLogLine && /Service Unavailable|503/i.test(latestLogLine))
        );
        const snipePct =
          colabOp && colabOp.maxAttempts > 0
            ? Math.min(100, Math.max(4, Math.round((Math.max(1, colabOp.attempt) / colabOp.maxAttempts) * 100)))
            : 0;

        const sessionBadge = (() => {
          if (isOnline) return { tone: 'success' as const, label: copy('在线运行中', 'Online') };
          if (isOpActive) {
            if (colabOp?.phase === 'sniping') {
              return {
                tone: 'info' as const,
                label: copy(
                  `抢占中 · 第 ${Math.max(1, colabOp.attempt)}/${colabOp.maxAttempts || 90} 次`,
                  `Sniping (${Math.max(1, colabOp.attempt)}/${colabOp.maxAttempts || 90})`
                )
              };
            }
            if (colabOp?.phase === 'authorizing_drive') {
              return { tone: 'info' as const, label: copy('等待 Drive 授权', 'Waiting Drive Auth') };
            }
            if (colabOp?.phase === 'bootstrapping') {
              return { tone: 'info' as const, label: copy('部署启动中', 'Bootstrapping') };
            }
            return { tone: 'info' as const, label: copy('正在分配 GPU…', 'Provisioning…') };
          }
          if (colabOp?.phase === 'failed') return { tone: 'danger' as const, label: copy('启动失败', 'Failed') };
          if (colabOp?.phase === 'cancelled') return { tone: 'neutral' as const, label: copy('已停止抢占', 'Cancelled') };
          return { tone: 'neutral' as const, label: copy('未开机', 'Stopped') };
        })();

        return (
          <Panel style={{ padding: 20 }}>
            {/* Header & Telemetry */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <h2 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>{copy('Colab 实例控制台（开机 / 抢占 / 关机）', 'Colab Instance Console')}</h2>
                  <Badge tone={sessionBadge.tone}>{sessionBadge.label}</Badge>
                </div>
                <div style={{ fontSize: 12, color: 'var(--ms-text-muted, #6b7280)', display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span>
                    {copy('算力点余额：', 'Balance: ')}
                    <strong style={{ color: 'var(--ms-text, #111827)' }}>{colabStatus?.balance ?? '—'}</strong>
                  </span>
                  {colabStatus?.usageRate ? (
                    <span>
                      {copy('当前消耗：', 'Rate: ')}
                      <strong style={{ color: 'var(--ms-text, #111827)' }}>{colabStatus.usageRate}</strong>
                    </span>
                  ) : null}
                  <span>
                    {copy('会话名：', 'Session: ')}
                    <code style={{ fontSize: 11.5 }}>{colabStatus?.sessionName || colabSessionName || 'maxsocial-g4'}</code>
                  </span>
                </div>
              </div>
              <Button variant="ghost" disabled={colabActionLoading === 'refresh'} onClick={() => void refreshColabStatus(true)}>
                <RefreshCw
                  size={14}
                  style={{
                    marginRight: 6,
                    animation: colabActionLoading === 'refresh' ? 'spin 1s linear infinite' : undefined
                  }}
                />
                {copy('刷新状态', 'Refresh')}
              </Button>
            </div>

            {/* Action Toolbar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
              <select
                value={colabGpu}
                disabled={busyAny || isOpActive}
                onChange={(e) => setColabGpu(e.target.value as ColabGpuType)}
                style={{
                  height: 36,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: '1px solid var(--ms-border, #d1d5db)',
                  background: isOpActive ? 'var(--ms-surface-muted, #f3f4f6)' : 'var(--ms-surface, #fff)',
                  color: isOpActive ? 'var(--ms-text-muted, #6b7280)' : 'var(--ms-text, #111827)',
                  fontSize: 13,
                  cursor: isOpActive ? 'not-allowed' : 'pointer'
                }}
              >
                {COLAB_GPUS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>

              <Button
                variant="primary"
                isLoading={colabActionLoading === 'start'}
                disabled={busyAny || isOpActive || isOnline}
                onClick={() => void handleColabAction('start')}
              >
                {colabActionLoading !== 'start' ? <Play size={14} style={{ marginRight: 6 }} /> : null}
                {copy('一键开机', 'Start')}
              </Button>

              <Button
                variant="secondary"
                isLoading={colabActionLoading === 'snipe'}
                disabled={busyAny || isOpActive || isOnline}
                onClick={() => void handleColabAction('snipe')}
              >
                {colabActionLoading !== 'snipe' ? <Zap size={14} style={{ marginRight: 6 }} /> : null}
                {copy('开启抢占模式', 'Snipe Mode')}
              </Button>

              {isOpActive ? (
                <button
                  type="button"
                  disabled={colabActionLoading === 'cancel'}
                  onClick={() => void handleColabAction('cancel')}
                  style={{
                    height: 36,
                    padding: '0 14px',
                    borderRadius: 8,
                    border: '1px solid #fecaca',
                    background: '#fef2f2',
                    color: '#dc2626',
                    fontSize: 13,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: colabActionLoading === 'cancel' ? 'wait' : 'pointer'
                  }}
                >
                  {colabActionLoading === 'cancel' ? (
                    <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
                  ) : (
                    <Square size={13} />
                  )}
                  {colabOp?.phase === 'sniping' ? copy('停止抢占', 'Stop Sniping') : copy('停止部署', 'Cancel')}
                </button>
              ) : null}

              <Button
                variant="secondary"
                isLoading={colabActionLoading === 'stop'}
                disabled={busyAny}
                onClick={() => void handleColabAction('stop')}
              >
                {colabActionLoading !== 'stop' ? <Power size={14} style={{ marginRight: 6 }} /> : null}
                {copy('一键关机止损', 'Stop VM')}
              </Button>
            </div>

            {/* Inline Feedback Toast */}
            {colabFeedback ? (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  marginBottom: 12,
                  fontSize: 12.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  background:
                    colabFeedback.tone === 'error'
                      ? '#fef2f2'
                      : colabFeedback.tone === 'success'
                        ? '#f0fdf4'
                        : '#eff6ff',
                  border:
                    colabFeedback.tone === 'error'
                      ? '1px solid #fecaca'
                      : colabFeedback.tone === 'success'
                        ? '1px solid #bbf7d0'
                        : '1px solid #bfdbfe',
                  color:
                    colabFeedback.tone === 'error'
                      ? '#b91c1c'
                      : colabFeedback.tone === 'success'
                        ? '#15803d'
                        : '#1d4ed8'
                }}
              >
                {colabFeedback.tone === 'error' ? (
                  <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                ) : (
                  <CheckCircle2 size={14} style={{ flexShrink: 0 }} />
                )}
                <span>{colabFeedback.message}</span>
              </div>
            ) : null}

            {/* Active Operation Live Status Card */}
            {isOpActive && colabOp ? (
              <div
                style={{
                  padding: 14,
                  borderRadius: 10,
                  border: '1px solid #bfdbfe',
                  background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.06) 0%, rgba(59, 130, 246, 0.02) 100%)',
                  marginBottom: 12
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Loader2 size={16} color="#2563eb" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }} />
                    <strong style={{ fontSize: 13.5, color: '#1e3a8a' }}>
                      {colabOp.phase === 'sniping'
                        ? copy(
                            `正在自动抢占 ${colabOp.gpu || colabGpu} 显卡 · 第 ${Math.max(1, colabOp.attempt)} / ${colabOp.maxAttempts || 90} 次`,
                            `Auto-sniping ${colabOp.gpu || colabGpu} · Attempt ${Math.max(1, colabOp.attempt)} / ${colabOp.maxAttempts || 90}`
                          )
                        : colabOp.phase === 'authorizing_drive'
                          ? copy('已分配显卡，等待 Google Drive 授权…', 'GPU acquired, waiting for Google Drive authorization…')
                          : colabOp.phase === 'bootstrapping'
                            ? copy(`正在部署 ${colabOp.gpu || colabGpu} 环境与公网隧道…`, `Bootstrapping ${colabOp.gpu || colabGpu} worker & tunnel…`)
                            : copy(`正在申请 ${colabOp.gpu || colabGpu} 实例…`, `Provisioning ${colabOp.gpu || colabGpu} instance…`)}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#1d4ed8', fontVariantNumeric: 'tabular-nums' }}>
                    <Clock size={13} />
                    <span>
                      {copy('已运行 ', 'Elapsed ')}
                      <strong>{formatElapsed(colabOp.startedAt, nowMs)}</strong>
                    </span>
                  </div>
                </div>

                <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.5, marginBottom: colabOp.phase === 'sniping' ? 10 : 0 }}>
                  {colabOp.phase === 'sniping'
                    ? copy(
                        `Google ${colabOp.gpu || colabGpu} 显卡池暂时紧缺，后台每 20 秒自动探测一次余量；抢到后将自动挂载 Drive 并打通隧道。可随时点上方「停止抢占」改选 A100。`,
                        `Polling Google Colab every 20s for ${colabOp.gpu || colabGpu} capacity. Will auto-deploy once acquired.`
                      )
                    : colabOp.phase === 'bootstrapping'
                      ? copy('正在同步 common-workflow、检查权重并拉起 ComfyUI + Worker 服务，通常需 1–3 分钟。', 'Syncing workspace and starting ComfyUI + Worker services.')
                      : colabOp.phase === 'authorizing_drive'
                        ? copy('请点击下方授权链接完成 Drive 挂载；超时将自动切 HuggingFace 直拉权重。', 'Complete Drive auth below or wait for auto-fallback to HF pull.')
                        : copy('正在连接 Google Colab 分配计算资源，请稍候…', 'Requesting GPU assignment from Google Colab…')}
                </div>

                {colabOp.phase === 'sniping' ? (
                  <div>
                    <div
                      style={{
                        height: 6,
                        borderRadius: 999,
                        background: '#dbeafe',
                        overflow: 'hidden',
                        marginBottom: 8
                      }}
                    >
                      <div
                        style={{
                          width: `${snipePct}%`,
                          height: '100%',
                          borderRadius: 999,
                          background: 'linear-gradient(90deg, #2563eb, #3b82f6)',
                          transition: 'width 0.4s ease'
                        }}
                      />
                    </div>
                    {latestLogLine ? (
                      <div
                        style={{
                          fontSize: 11.5,
                          color: '#475569',
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                        title={latestLogLine}
                      >
                        {copy('最新动态：', 'Latest: ')}
                        {latestLogLine}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Failed Operation Diagnosis Card */}
            {!isOpActive && !isOnline && colabOp?.phase === 'failed' ? (
              <div
                style={{
                  padding: 14,
                  borderRadius: 10,
                  border: '1px solid #fecaca',
                  background: '#fef2f2',
                  marginBottom: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flex: 1, minWidth: 240 }}>
                  <AlertTriangle size={16} color="#dc2626" style={{ marginTop: 2, flexShrink: 0 }} />
                  <div style={{ fontSize: 12.5, color: '#991b1b', lineHeight: 1.5 }}>
                    <div style={{ fontWeight: 600, marginBottom: 2 }}>
                      {is503Error
                        ? copy(`${colabOp.gpu || colabGpu} 当前区域暂无可用余量（503 Service Unavailable）`, `${colabOp.gpu || colabGpu} temporarily unavailable (503)`)
                        : copy('上次开机 / 部署未能完成', 'Last provisioning failed')}
                    </div>
                    <div style={{ color: '#b91c1c' }}>
                      {is503Error
                        ? copy('建议开启「自动抢占模式」由后台每 20 秒自动重试，或在上方改选 A100 后开机。', 'Use Snipe Mode to auto-retry every 20s, or switch GPU to A100.')
                        : colabOp.error || copy('请展开下方日志查看具体原因。', 'Check logs below for details.')}
                    </div>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  isLoading={colabActionLoading === 'snipe'}
                  disabled={busyAny}
                  onClick={() => void handleColabAction('snipe')}
                >
                  {colabActionLoading !== 'snipe' ? <Zap size={14} style={{ marginRight: 6 }} /> : null}
                  {copy('改用抢占模式重试', 'Retry with Snipe Mode')}
                </Button>
              </div>
            ) : null}

            {/* Drive Auth Callout */}
            {colabOp?.driveAuthUrl ? (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid var(--ms-accent, #2563eb)',
                  background: 'var(--ms-accent-soft, rgba(37, 99, 235, 0.06))',
                  marginBottom: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap'
                }}
              >
                <div style={{ fontSize: 13 }}>
                  <strong>{copy('需要 Google Drive 授权（3 分钟内未点将自动切 HF 直拉权重）：', 'Google Drive authorization required (auto-fallback to HF pull after timeout):')}</strong>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <a
                    href={colabOp.driveAuthUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 12px',
                      borderRadius: 8,
                      background: 'var(--ms-accent, #2563eb)',
                      color: '#fff',
                      fontSize: 12,
                      fontWeight: 600,
                      textDecoration: 'none'
                    }}
                  >
                    <ExternalLink size={13} />
                    {copy('1. 打开授权页面', '1. Open Auth Page')}
                  </a>
                  <Button
                    variant="secondary"
                    isLoading={colabActionLoading === 'confirm-drive'}
                    disabled={busyAny}
                    onClick={() => void handleColabAction('confirm-drive')}
                  >
                    {copy('2. 我已授权，继续挂载', '2. Authorized, Continue')}
                  </Button>
                </div>
              </div>
            ) : null}

            {colabStatus?.statusError ? (
              <div style={{ fontSize: 12, color: 'var(--ms-danger, #dc2626)', marginBottom: 10 }}>
                {colabStatus.statusError}
              </div>
            ) : null}

            {/* Collapsible Terminal Log Drawer */}
            {displayLogs.length > 0 ? (
              <div
                style={{
                  borderRadius: 10,
                  overflow: 'hidden',
                  border: '1px solid #1e293b',
                  background: '#0f172a'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 12px',
                    background: '#1e293b',
                    color: '#cbd5e1',
                    fontSize: 12
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setColabLogOpen((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      background: 'transparent',
                      border: 'none',
                      color: '#e2e8f0',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0
                    }}
                  >
                    <Terminal size={13} />
                    <span>{copy('实时运行日志', 'Live Logs')}</span>
                    <span style={{ color: '#94a3b8', fontWeight: 400 }}>({displayLogs.length})</span>
                    {colabLogOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {colabLogOpen ? (
                      <button
                        type="button"
                        onClick={() => setColabLogTall((v) => !v)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#94a3b8',
                          fontSize: 11.5,
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        {colabLogTall ? copy('标准高度', 'Compact') : copy('加高视图', 'Expand')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(displayLogs.join('\n'));
                        setColabLogCopied(true);
                        setTimeout(() => setColabLogCopied(false), 1800);
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        background: 'transparent',
                        border: 'none',
                        color: colabLogCopied ? '#4ade80' : '#94a3b8',
                        fontSize: 11.5,
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      {colabLogCopied ? <Check size={12} /> : <Copy size={12} />}
                      {colabLogCopied ? copy('已复制', 'Copied') : copy('复制', 'Copy')}
                    </button>
                  </div>
                </div>
                {colabLogOpen ? (
                  <pre
                    ref={colabLogRef}
                    style={{
                      margin: 0,
                      padding: '10px 12px',
                      color: '#e2e8f0',
                      fontSize: 11.5,
                      lineHeight: 1.55,
                      maxHeight: colabLogTall ? 360 : 165,
                      overflowY: 'auto',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
                    }}
                  >
                    {displayLogs.slice(-60).join('\n')}
                  </pre>
                ) : null}
              </div>
            ) : null}
          </Panel>
        );
      })() : null}

      {/* CompShare Lifecycle Console */}
      {selectedId === 'compshare' && canManage ? (() => {
        const displayState = activeCsInstance?.state || '';
        const isRunning = /running|started/i.test(displayState);
        const isPendingStart = csPending?.action === 'start' && (!activeCsInstance || activeCsInstance.id === csPending.instanceId);
        const isPendingStop = csPending?.action === 'stop' && (!activeCsInstance || activeCsInstance.id === csPending.instanceId);
        const badgeLabel = isPendingStart && !isRunning
          ? copy('启动中…', 'Starting…')
          : isPendingStop && isRunning
            ? copy('关机中…', 'Stopping…')
            : displayState;
        const badgeTone: 'success' | 'warning' | 'neutral' =
          isPendingStart || isPendingStop || isCsTransitional
            ? 'warning'
            : isRunning
              ? 'success'
              : 'neutral';
        const elapsedSec = csPending ? Math.max(0, Math.floor((nowMs - csPending.startedAt) / 1000)) : 0;

        return (
        <Panel style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 4px' }}>{copy('优云智算实例控制台（开机 / 关机）', 'CompShare Instance Console')}</h2>
              <div style={{ fontSize: 12, color: 'var(--ms-text-muted, #6b7280)' }}>
                {activeCsInstance ? (
                  <span>
                    {copy('当前实例：', 'Instance: ')}
                    <code>{activeCsInstance.id}</code> · {activeCsInstance.gpu || activeCsInstance.name} ·{' '}
                    <Badge tone={badgeTone}>{badgeLabel}</Badge>
                  </span>
                ) : csStatus?.configured ? (
                  copy('未匹配到实例，请在下方填写实例 ID 或点击刷新。', 'No matching instance found; fill Instance ID below or refresh.')
                ) : (
                  copy('在下方填好优云 PublicKey / PrivateKey 和实例 ID 并保存后，即可在此一键开关机。', 'Save CompShare PublicKey, PrivateKey, and Instance ID below to enable start/stop.')
                )}
              </div>
            </div>
            <Button variant="ghost" isLoading={csRefreshing} disabled={csBusy !== null} onClick={() => void refreshCompshareStatus(true)}>
              {!csRefreshing ? <RefreshCw size={14} style={{ marginRight: 6 }} /> : null}
              {copy('刷新实例', 'Refresh')}
            </Button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Button
              variant="primary"
              isLoading={csBusy === 'start' || isPendingStart}
              disabled={!currentProvider.hasCompshareCredentials || !compshareInstanceId.trim() || csBusy !== null || isPendingStart || isPendingStop}
              onClick={() => void handleCompshareAction('start')}
            >
              {csBusy !== 'start' && !isPendingStart ? <Play size={14} style={{ marginRight: 6 }} /> : null}
              {csBusy === 'start' || isPendingStart ? copy('开机中…', 'Starting…') : copy('一键开机', 'Start Instance')}
            </Button>
            <Button
              variant="secondary"
              isLoading={csBusy === 'stop' || isPendingStop}
              disabled={!currentProvider.hasCompshareCredentials || !compshareInstanceId.trim() || csBusy !== null || isPendingStart || isPendingStop}
              onClick={() => void handleCompshareAction('stop')}
            >
              {csBusy !== 'stop' && !isPendingStop ? <Power size={14} style={{ marginRight: 6 }} /> : null}
              {csBusy === 'stop' || isPendingStop ? copy('关机中…', 'Stopping…') : copy('一键关机止损', 'Stop Instance')}
            </Button>
          </div>

          {csPending || isCsTransitional || csFeedback ? (
            <div
              style={{
                marginTop: 12,
                padding: '10px 12px',
                borderRadius: 10,
                fontSize: 12,
                lineHeight: 1.5,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
                background:
                  csFeedback?.tone === 'error'
                    ? 'rgba(220, 38, 38, 0.08)'
                    : csFeedback?.tone === 'success' && !csPending && !isCsTransitional
                      ? 'rgba(22, 163, 74, 0.09)'
                      : 'rgba(37, 99, 235, 0.08)',
                border:
                  csFeedback?.tone === 'error'
                    ? '1px solid rgba(220, 38, 38, 0.25)'
                    : csFeedback?.tone === 'success' && !csPending && !isCsTransitional
                      ? '1px solid rgba(22, 163, 74, 0.25)'
                      : '1px solid rgba(37, 99, 235, 0.22)',
                color:
                  csFeedback?.tone === 'error'
                    ? 'var(--ms-danger, #dc2626)'
                    : csFeedback?.tone === 'success' && !csPending && !isCsTransitional
                      ? '#15803d'
                      : 'var(--ms-text, #1f2937)'
              }}
            >
              <span>
                {csPending
                  ? csPending.action === 'start'
                    ? copy(
                        `实例 ${csPending.instanceId} 正在开机中（已耗时 ${elapsedSec}s，预计 30–60 秒），每 3 秒自动同步状态…`,
                        `Instance ${csPending.instanceId} is starting (${elapsedSec}s elapsed, est. 30–60s). Auto-syncing every 3s…`
                      )
                    : copy(
                        `实例 ${csPending.instanceId} 正在关机中（已耗时 ${elapsedSec}s），每 3 秒自动同步状态…`,
                        `Instance ${csPending.instanceId} is stopping (${elapsedSec}s elapsed). Auto-syncing every 3s…`
                      )
                  : isCsTransitional && activeCsInstance
                    ? copy(
                        `实例 ${activeCsInstance.id} 当前处于过渡状态（${activeCsInstance.state}），每 3 秒自动同步状态…`,
                        `Instance ${activeCsInstance.id} is transitioning (${activeCsInstance.state}). Auto-syncing every 3s…`
                      )
                    : csFeedback?.message}
              </span>
              {csPending || isCsTransitional ? (
                <Badge tone="warning">{copy('自动同步中', 'Auto-syncing')}</Badge>
              ) : null}
            </div>
          ) : null}

          {csStatus?.instances && csStatus.instances.length > 0 ? (
            <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {csStatus.instances.map((inst) => (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => {
                    setCompshareInstanceId(inst.id);
                    setCsFeedback(null);
                  }}
                  style={{
                    fontSize: 12,
                    padding: '4px 10px',
                    borderRadius: 8,
                    border: compshareInstanceId === inst.id ? '1.5px solid var(--ms-accent, #2563eb)' : '1px solid var(--ms-border, #e5e7eb)',
                    background: 'transparent',
                    cursor: 'pointer'
                  }}
                >
                  <code>{inst.id}</code> ({inst.gpu || inst.name} · {inst.state})
                </button>
              ))}
            </div>
          ) : null}

          {csStatus?.error && csStatus.error !== 'missing_compshare_credentials' ? (
            <div style={{ fontSize: 12, color: 'var(--ms-danger, #dc2626)', marginTop: 8 }}>{csStatus.error}</div>
          ) : null}
        </Panel>
        );
      })() : null}

      <Panel style={{ padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 4px' }}>
              {copy(`配置 ${currentMeta.zh}`, `Configure ${currentMeta.en}`)}
            </h2>
            <p style={{ fontSize: 13, color: 'var(--ms-text-muted, #6b7280)', margin: 0 }}>
              {currentProvider.source === 'legacy'
                ? copy('已自动读取你之前在「视频生成」里配置的优云智算地址与密钥，可直接使用或编辑。', 'Automatically migrated your previous CompShare settings from Video Generation.')
                : copy(currentMeta.descZh, currentMeta.descEn)}
            </p>
          </div>
          {!isDefault && currentProvider.configured && canManage ? (
            <Button variant="secondary" isLoading={saving} disabled={testing} onClick={() => void handleSetDefaultOnly(selectedId)}>
              {!saving ? <Star size={14} style={{ marginRight: 6 }} /> : null}
              {copy('设为默认节点', 'Set as Default')}
            </Button>
          ) : null}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <Input
              label={copy('GPU Worker 服务地址（8190）', 'GPU Worker Base URL (8190)')}
              value={workerUrl}
              disabled={!canManage}
              onChange={(e) => setWorkerUrl(e.target.value)}
              placeholder={currentMeta.workerPlaceholder}
            />
          </div>

          <div>
            <Input
              label={copy('ComfyUI 服务地址（8188，可选）', 'ComfyUI Base URL (8188, Optional)')}
              value={comfyUrl}
              disabled={!canManage}
              onChange={(e) => setComfyUrl(e.target.value)}
              placeholder={copy(currentMeta.comfyPlaceholderZh, currentMeta.comfyPlaceholderEn)}
            />
            {currentProvider.effectiveComfyUrl && !comfyUrl.trim() ? (
              <div style={{ fontSize: 12, color: 'var(--ms-text-muted, #6b7280)', marginTop: 4 }}>
                {copy('自动推导地址：', 'Auto-derived URL: ')}
                <code>{currentProvider.effectiveComfyUrl}</code>
              </div>
            ) : null}
          </div>

          <div>
            <Input
              label={copy('Worker API Key（可选）', 'Worker API Key (Optional)')}
              type="password"
              value={apiKey}
              disabled={!canManage}
              onChange={(e) => {
                setApiKey(e.target.value);
                if (clearApiKey) setClearApiKey(false);
              }}
              placeholder={
                currentProvider.hasApiKey && !clearApiKey
                  ? copy('已加密保存密钥（留空保持不变，输入新值则覆盖）', 'Key saved (leave blank to keep, or enter new key)')
                  : copy('对应节点 WORKER_API_KEY；若未设鉴权可留空', 'Matches WORKER_API_KEY on the node; leave blank if open')
              }
            />
            {currentProvider.hasApiKey && !clearApiKey ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                <Badge tone="success">{copy('已加密保存', 'Encrypted')}</Badge>
                {canManage ? (
                  <button
                    type="button"
                    onClick={() => {
                      setClearApiKey(true);
                      setApiKey('');
                    }}
                    style={{ fontSize: 12, color: 'var(--ms-danger, #dc2626)', background: 'none', border: 'none', cursor: 'pointer' }}
                  >
                    {copy('清除此节点密钥', 'Clear key')}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {selectedId === 'colab' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <Input
                label={copy('Colab 会话名', 'Colab Session Name')}
                value={colabSessionName}
                disabled={!canManage}
                onChange={(e) => setColabSessionName(e.target.value)}
                placeholder="maxsocial-g4"
              />
              <Input
                label={copy('Drive 授权超时（秒，超时自动直拉 HF）', 'Drive Auth Timeout (sec)')}
                value={driveAuthTimeoutSec}
                disabled={!canManage}
                onChange={(e) => setDriveAuthTimeoutSec(e.target.value)}
                placeholder="180"
              />
              <div style={{ gridColumn: '1 / -1' }}>
                <Input
                  label={copy('Cloudflare Tunnel Token（用于开机自动打通公网域名）', 'Cloudflare Tunnel Token')}
                  type="password"
                  value={tunnelToken}
                  disabled={!canManage}
                  onChange={(e) => {
                    setTunnelToken(e.target.value);
                    if (clearTunnelToken) setClearTunnelToken(false);
                  }}
                  placeholder={
                    currentProvider.hasTunnelToken && !clearTunnelToken
                      ? copy('已加密保存 Tunnel Token（留空保持不变）', 'Tunnel token saved (leave blank to keep)')
                      : copy('粘贴 eyJ... 开头的 Cloudflare Tunnel Token', 'Paste eyJ... Cloudflare Tunnel Token')
                  }
                />
              </div>
            </div>
          ) : null}

          {selectedId === 'compshare' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <Input
                label={copy('优云实例 ID（用于开关机）', 'CompShare Instance ID')}
                value={compshareInstanceId}
                disabled={!canManage}
                onChange={(e) => setCompshareInstanceId(e.target.value)}
                placeholder="cpod-1y8ok2f4w8mi"
              />
              <Input
                label={copy('优云 API PublicKey（公钥）', 'CompShare PublicKey')}
                type="password"
                value={compsharePublicKey}
                disabled={!canManage}
                onChange={(e) => {
                  setCompsharePublicKey(e.target.value);
                  if (clearCompshareCredentials) setClearCompshareCredentials(false);
                }}
                placeholder={
                  currentProvider.hasCompshareCredentials && !clearCompshareCredentials
                    ? copy('已加密保存（留空保持不变）', 'Saved (leave blank to keep)')
                    : copy('优云控制台 API 公钥', 'CompShare API PublicKey')
                }
              />
              <Input
                label={copy('优云 API PrivateKey（私钥）', 'CompShare PrivateKey')}
                type="password"
                value={compsharePrivateKey}
                disabled={!canManage}
                onChange={(e) => {
                  setCompsharePrivateKey(e.target.value);
                  if (clearCompshareCredentials) setClearCompshareCredentials(false);
                }}
                placeholder={
                  currentProvider.hasCompshareCredentials && !clearCompshareCredentials
                    ? copy('已加密保存（留空保持不变）', 'Saved (leave blank to keep)')
                    : copy('优云控制台 API 私钥', 'CompShare API PrivateKey')
                }
              />
            </div>
          ) : null}

          {notice ? (
            <div style={{ fontSize: 13, color: 'var(--ms-success, #16a34a)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={15} />
              <span>{notice}</span>
            </div>
          ) : null}
          {error ? (
            <div style={{ fontSize: 13, color: 'var(--ms-danger, #dc2626)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <XCircle size={15} />
              <span>{error}</span>
            </div>
          ) : null}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Button variant="primary" isLoading={saving} disabled={!canManage || testing} onClick={() => void handleSave(false)}>
              {copy('保存配置', 'Save')}
            </Button>
            {!isDefault && canManage ? (
              <Button variant="secondary" isLoading={saving} disabled={testing || (!workerUrl.trim() && !comfyUrl.trim())} onClick={() => void handleSave(true)}>
                {!saving ? <Star size={14} style={{ marginRight: 6 }} /> : null}
                {copy('保存并设为默认', 'Save & Set Default')}
              </Button>
            ) : null}
            <Button variant="secondary" isLoading={testing} disabled={!canManage || saving || (!workerUrl.trim() && !comfyUrl.trim())} onClick={() => void handleTest()}>
              {!testing ? <RefreshCw size={14} style={{ marginRight: 6 }} /> : null}
              {copy('测试双端连接', 'Test Connection')}
            </Button>
            {selectedId === 'colab' && canManage ? (
              <Button
                variant="ghost"
                disabled={saving || testing}
                onClick={() => {
                  setWorkerUrl('https://colab-worker.openwic.com');
                  setComfyUrl('https://colab-comfy.openwic.com');
                }}
              >
                <Sparkles size={14} style={{ marginRight: 6 }} />
                {copy('填入 Colab 默认域名', 'Fill Colab URLs')}
              </Button>
            ) : null}
          </div>
        </div>
      </Panel>

      {testResult ? (
        <Panel style={{ padding: 20 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 14px' }}>{copy('双端健康检测结果', 'Live Health Check')}</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--ms-border, #e5e7eb)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                  <Server size={15} /> GPU Worker (8190)
                </span>
                <Badge tone={testResult.worker.ok ? 'success' : testResult.worker.configured ? 'danger' : 'neutral'}>
                  {testResult.worker.ok ? copy('在线', 'Online') : testResult.worker.configured ? copy('异常', 'Failed') : copy('未配置', 'Unconfigured')}
                </Badge>
              </div>
              {testResult.worker.url ? <div style={{ fontSize: 12, color: 'var(--ms-text-muted, #6b7280)', marginBottom: 6 }}><code>{testResult.worker.url}</code></div> : null}
              {testResult.worker.ok ? (
                <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {testResult.worker.gpu ? <div>{copy('显卡：', 'GPU: ')}<strong>{testResult.worker.gpu}</strong></div> : null}
                  <div>
                    HyperSwap: {testResult.worker.hyperswapReady ? '✅' : '⚠️'} · ComfyUI: {testResult.worker.comfyReady ? '✅' : '⚠️'} · {copy('排队：', 'Queue: ')}
                    {testResult.worker.queueDepth ?? 0}
                  </div>
                </div>
              ) : testResult.worker.error ? (
                <div style={{ fontSize: 12, color: 'var(--ms-danger, #dc2626)' }}>{testResult.worker.error}</div>
              ) : null}
            </div>

            <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--ms-border, #e5e7eb)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                  <Cpu size={15} /> ComfyUI (8188)
                </span>
                <Badge tone={testResult.comfy.ok ? 'success' : testResult.comfy.configured ? 'danger' : 'neutral'}>
                  {testResult.comfy.ok ? copy('在线', 'Online') : testResult.comfy.configured ? copy('异常', 'Failed') : copy('未配置', 'Unconfigured')}
                </Badge>
              </div>
              {testResult.comfy.url ? <div style={{ fontSize: 12, color: 'var(--ms-text-muted, #6b7280)', marginBottom: 6 }}><code>{testResult.comfy.url}</code></div> : null}
              {testResult.comfy.ok ? (
                <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div>
                    ComfyUI {testResult.comfy.version ?? ''} {testResult.comfy.vramTotalGb ? `· ${testResult.comfy.vramTotalGb} GB VRAM` : ''}
                  </div>
                  <div>
                    Qwen 2.1 Turbo {copy('首帧锚点节点：', 'Anchor Node: ')}
                    {testResult.comfy.qwenAnchorReady ? '✅ 就绪' : '⚠️ 未检测到'}
                  </div>
                </div>
              ) : testResult.comfy.error ? (
                <div style={{ fontSize: 12, color: 'var(--ms-danger, #dc2626)' }}>{testResult.comfy.error}</div>
              ) : null}
            </div>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
