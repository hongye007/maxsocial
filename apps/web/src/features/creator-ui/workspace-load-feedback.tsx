'use client';

import Link from 'next/link';
import { ChevronDown, CircleAlert, Home, Loader2, LogIn, RefreshCw, WifiOff } from 'lucide-react';

import { ApiError, clearAuthSession, getStoredAuthToken } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button } from '../../ui/primitives';

export type WorkspaceLoadFailure =
  | { kind: 'session'; expired: boolean; loginHref: string }
  | { kind: 'connection' }
  | { kind: 'other'; detail?: string };

export function describeWorkspaceLoadFailure(cause: unknown): WorkspaceLoadFailure {
  if (cause instanceof ApiError && cause.status === 401) {
    const expired = Boolean(getStoredAuthToken());
    clearAuthSession();
    const { pathname, search, hash } = window.location;
    const next = pathname + search + hash;
    return { kind: 'session', expired, loginHref: `/login?${new URLSearchParams({ next })}` };
  }

  if (cause instanceof TypeError || (cause instanceof DOMException && cause.name === 'AbortError')) {
    return { kind: 'connection' };
  }

  return { kind: 'other', detail: cause instanceof Error ? cause.message : undefined };
}

export function WorkspaceLoadingState({ label }: { label?: string }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const title = label || (zh ? '正在加载工作区…' : 'Loading workspace…');
  const subtitle = zh ? '正在同步项目、素材与任务状态' : 'Syncing your projects, assets, and tasks';

  return (
    <section
      role="status"
      aria-live="polite"
      style={{
        display: 'grid',
        gap: 20,
        padding: '24px 0',
        maxWidth: 1120,
        margin: '0 auto'
      }}
    >
      <style>{`
        @keyframes cwLoadSpin { to { transform: rotate(360deg); } }
        @keyframes cwLoadPulse { 0%, 100% { opacity: 0.48; } 50% { opacity: 0.92; } }
      `}</style>

      {/* Top status bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '14px 18px',
          borderRadius: 14,
          border: '1px solid var(--color-border, #e2e8f0)',
          background: 'var(--color-surface, #ffffff)',
          boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: '999px',
              background: 'rgba(22, 163, 74, 0.10)',
              color: '#16a34a',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Loader2 size={18} style={{ animation: 'cwLoadSpin 0.9s linear infinite' }} aria-hidden="true" />
          </span>
          <div style={{ display: 'grid', gap: 2 }}>
            <strong style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-text, #0f172a)' }}>{title}</strong>
            <span style={{ fontSize: 12, color: 'var(--color-text-muted, #64748b)' }}>{subtitle}</span>
          </div>
        </div>
        <div
          style={{
            width: 84,
            height: 28,
            borderRadius: 8,
            background: 'var(--color-bg, #f1f5f9)',
            animation: 'cwLoadPulse 1.5s ease-in-out infinite'
          }}
        />
      </div>

      {/* Skeleton grid */}
      <div
        aria-hidden="true"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
          gap: 14
        }}
      >
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            style={{
              borderRadius: 14,
              border: '1px solid var(--color-border, #e2e8f0)',
              background: 'var(--color-surface, #ffffff)',
              padding: 12,
              display: 'grid',
              gap: 10
            }}
          >
            <div
              style={{
                width: '100%',
                aspectRatio: '16 / 10',
                borderRadius: 10,
                background: 'var(--color-bg, #f1f5f9)',
                animation: `cwLoadPulse 1.5s ease-in-out ${idx * 0.08}s infinite`
              }}
            />
            <div style={{ display: 'grid', gap: 6 }}>
              <div
                style={{
                  width: '72%',
                  height: 12,
                  borderRadius: 6,
                  background: 'var(--color-bg, #f1f5f9)',
                  animation: `cwLoadPulse 1.5s ease-in-out ${idx * 0.08}s infinite`
                }}
              />
              <div
                style={{
                  width: '44%',
                  height: 10,
                  borderRadius: 6,
                  background: 'var(--color-bg, #f1f5f9)',
                  animation: `cwLoadPulse 1.5s ease-in-out ${idx * 0.08}s infinite`
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function WorkspaceLoadFeedback({ failure, onRetry }: { failure: WorkspaceLoadFailure; onRetry: () => void }) {
  const { t, locale } = useI18n();
  const zh = locale === 'zh-CN';
  const session = failure.kind === 'session';
  const reason = session && failure.expired ? 'expired' : failure.kind;
  const Icon = session ? LogIn : failure.kind === 'connection' ? WifiOff : CircleAlert;
  const badgeStyle = session
    ? { background: 'rgba(22, 163, 74, 0.10)', color: '#16a34a' }
    : failure.kind === 'connection'
      ? { background: 'rgba(245, 158, 11, 0.12)', color: '#d97706' }
      : { background: 'rgba(239, 68, 68, 0.10)', color: '#dc2626' };

  return (
    <section
      className="cw-workspace-feedback"
      style={{
        minHeight: '62vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 16px'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 440,
          borderRadius: 16,
          border: '1px solid var(--color-border, #e2e8f0)',
          background: 'var(--color-surface, #ffffff)',
          boxShadow: '0 10px 32px rgba(15, 23, 42, 0.06)',
          padding: '32px 28px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 16
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 52,
            height: 52,
            borderRadius: '999px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            ...badgeStyle
          }}
        >
          <Icon size={24} />
        </span>

        <div role={session ? 'status' : 'alert'} style={{ display: 'grid', gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--color-text, #0f172a)' }}>
            {t(`workspaceLoad.${reason}.title`)}
          </h1>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--color-text-muted, #64748b)' }}>
            {t(`workspaceLoad.${reason}.description`)}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
          {session ? (
            <Link className="ms-button ms-button--primary ms-button--md" href={failure.loginHref}>
              <LogIn size={14} aria-hidden="true" />
              <span>{t(failure.expired ? 'workspaceLoad.signInAgain' : 'auth.login.submit')}</span>
            </Link>
          ) : (
            <Button variant="primary" onClick={onRetry}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>{t('workspaceLoad.retry')}</span>
            </Button>
          )}
          <Link className="ms-button ms-button--secondary ms-button--md" href="/home">
            <Home size={14} aria-hidden="true" />
            <span>{zh ? '返回创作首页' : 'Back to Home'}</span>
          </Link>
        </div>

        {failure.kind === 'other' && failure.detail ? (
          <details
            style={{
              width: '100%',
              marginTop: 4,
              textAlign: 'left',
              borderRadius: 10,
              border: '1px solid var(--color-border, #e2e8f0)',
              background: 'var(--color-bg, #f8fafc)',
              padding: '8px 12px'
            }}
          >
            <summary
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                fontWeight: 500,
                color: 'var(--color-text-muted, #64748b)',
                cursor: 'pointer',
                listStyle: 'none'
              }}
            >
              <ChevronDown size={13} aria-hidden="true" />
              <span>{t('workspaceLoad.details')}</span>
            </summary>
            <p
              style={{
                margin: '8px 0 2px',
                fontSize: 12,
                lineHeight: 1.5,
                color: '#b91c1c',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                wordBreak: 'break-word'
              }}
            >
              {failure.detail}
            </p>
          </details>
        ) : null}
      </div>
    </section>
  );
}
