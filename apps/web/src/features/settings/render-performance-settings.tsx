'use client';

import { useEffect, useState } from 'react';
import { Cpu, ShieldCheck, Zap } from 'lucide-react';
import {
  getRenderPerformance,
  setRenderPerformance,
  type RenderPerformanceConfig,
  type RenderPerformanceMode
} from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Panel } from '../../ui/primitives';

const PRESETS: Array<{
  mode: RenderPerformanceMode;
  Icon: typeof Zap;
  titleZh: string;
  titleEn: string;
  badgeZh?: string;
  badgeEn?: string;
  descZh: string;
  descEn: string;
}> = [
  {
    mode: 'fast',
    Icon: Zap,
    titleZh: '极速模式',
    titleEn: 'Fast',
    badgeZh: '推荐',
    badgeEn: 'Recommended',
    descZh: '开启 GPU 硬件加速与多核并发（最多 4 并发），出片最快；若防闪烁质检未过将自动降级重渲。',
    descEn: 'GPU hardware acceleration with multi-core concurrency (up to 4). Auto-falls back if temporal QA flags flicker.'
  },
  {
    mode: 'balanced',
    Icon: Cpu,
    titleZh: '均衡模式',
    titleEn: 'Balanced',
    descZh: '开启 GPU 硬件加速与 2 并发，兼顾渲染速度与后台办公流畅度。',
    descEn: 'GPU hardware acceleration with 2 concurrent workers to keep the system responsive.'
  },
  {
    mode: 'safe',
    Icon: ShieldCheck,
    titleZh: '兼容稳定',
    titleEn: 'Compatible',
    descZh: '使用纯 CPU 软渲染与单并发，适合老旧显卡或驱动异常设备兜底使用。',
    descEn: 'Deterministic CPU software rendering with single concurrency for older GPUs or driver issues.'
  }
];

const RENDER_ENGINES: Array<{
  id: 'html-player';
  name: string;
  badgeZh: string;
  badgeEn: string;
  tone: 'success' | 'neutral';
  descZh: string;
  descEn: string;
  installHint?: string;
}> = [
  {
    id: 'html-player',
    name: 'HTML Player',
    badgeZh: '内置默认 · MIT · 硬件加速',
    badgeEn: 'Built-in · MIT · Hardware Accel',
    tone: 'success',
    descZh: '纯 MIT 确定性 HTML/CSS/SVG/GSAP 渲染引擎，支持 Chromium GPU 光栅化、多标签并行抓帧与 macOS VideoToolbox / NVIDIA NVENC 硬件编码，支持 16:9 / 9:16 一源双出，无商业授权顾虑。',
    descEn: 'Pure-MIT deterministic HTML/CSS/SVG/GSAP engine with Chromium GPU rasterization, multi-tab capture, and VideoToolbox/NVENC hardware H.264 encoding.'
  }
];

export function RenderPerformanceSettings({
  workspaceId,
  canManage
}: {
  workspaceId: string;
  canManage: boolean;
}) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const [config, setConfig] = useState<RenderPerformanceConfig>({ mode: 'fast', concurrency: null });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void getRenderPerformance(workspaceId)
      .then((next) => {
        if (!cancelled) setConfig(next);
      })
      .catch(() => {
        if (!cancelled) setConfig({ mode: 'fast', concurrency: null });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  async function save(next: RenderPerformanceConfig) {
    if (!canManage || saving) return;
    const prev = config;
    setConfig(next);
    setSaving(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const saved = await setRenderPerformance(workspaceId, next);
      setConfig(saved);
      setStatusMessage(zh ? '已保存，下一条视频渲染任务立即生效。' : 'Saved. Applies to the next render task.');
    } catch (caught) {
      setConfig(prev);
      setErrorMessage(
        caught instanceof Error
          ? caught.message
          : zh
            ? '保存渲染性能设置失败。'
            : 'Failed to save render performance settings.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel as="section" className="ms-render-perf" aria-labelledby="settings-render-performance">
      <div className="ms-settings-device-header">
        <div>
          <h2 id="settings-render-performance">{zh ? '视频渲染性能' : 'Video Render Performance'}</h2>
          <p className="ms-settings-device-caption">
            {zh
              ? '控制本地 Runtime 渲染视频成片时的 GPU 硬件加速与并发帧数。'
              : 'Configure GPU hardware acceleration and worker concurrency for local video renders.'}
          </p>
        </div>
        <div className="ms-render-perf__concurrency">
          <label htmlFor="ms-render-perf-concurrency">{zh ? '最大并发数' : 'Max concurrency'}</label>
          <select
            id="ms-render-perf-concurrency"
            className="ms-select"
            disabled={!canManage || loading || saving}
            value={config.concurrency === null ? 'auto' : String(config.concurrency)}
            onChange={(event) => {
              const raw = event.target.value;
              void save({
                mode: config.mode,
                concurrency: raw === 'auto' ? null : Number(raw)
              });
            }}
          >
            <option value="auto">{zh ? '自动（按预设）' : 'Auto (preset)'}</option>
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="4">4</option>
          </select>
        </div>
      </div>

      <div className="ms-render-perf__grid" role="radiogroup" aria-label={zh ? '渲染性能模式' : 'Render performance mode'}>
        {PRESETS.map(({ mode, Icon, titleZh, titleEn, badgeZh, badgeEn, descZh, descEn }) => {
          const active = config.mode === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={active}
              className={`ms-render-perf__card${active ? ' is-active' : ''}`}
              disabled={!canManage || loading || saving}
              onClick={() => void save({ mode, concurrency: config.concurrency })}
            >
              <div className="ms-render-perf__card-head">
                <span className="ms-render-perf__icon" aria-hidden="true">
                  <Icon size={15} strokeWidth={1.7} />
                </span>
                <strong>{zh ? titleZh : titleEn}</strong>
                {badgeZh ? <Badge tone="success">{zh ? badgeZh : badgeEn}</Badge> : null}
              </div>
              <p>{zh ? descZh : descEn}</p>
            </button>
          );
        })}
      </div>

      {statusMessage ? (
        <p className="ms-settings-device-caption" role="status" aria-live="polite">
          {statusMessage}
        </p>
      ) : null}
      {errorMessage ? (
        <p className="ms-inline-error" role="alert">
          {errorMessage}
        </p>
      ) : null}

      <div className="ms-settings-device-header" style={{ marginTop: 'var(--space-5, 20px)' }}>
        <div>
          <h3>{zh ? '本地渲染引擎与授权边界' : 'Local Render Engines & Licensing'}</h3>
          <p className="ms-settings-device-caption">
            {zh
              ? '默认使用内置 MIT 引擎开箱出片；外置引擎由用户按需自行安装并通过 Runtime Doctor 检测。'
              : 'Uses the built-in MIT engine by default; optional third-party engines are user-installed and probed by Runtime Doctor.'}
          </p>
        </div>
      </div>

      <div className="ms-render-perf__grid" aria-label={zh ? '本地渲染引擎清单' : 'Local render engines'}>
        {RENDER_ENGINES.map((engine) => (
          <div key={engine.id} className={`ms-render-perf__card${engine.id === 'html-player' ? ' is-active' : ''}`}>
            <div className="ms-render-perf__card-head">
              <strong>{engine.name}</strong>
              <Badge tone={engine.tone}>{zh ? engine.badgeZh : engine.badgeEn}</Badge>
            </div>
            <p>{zh ? engine.descZh : engine.descEn}</p>
            {engine.installHint ? (
              <p className="ms-settings-device-caption">
                <code>{engine.installHint}</code>
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </Panel>
  );
}
