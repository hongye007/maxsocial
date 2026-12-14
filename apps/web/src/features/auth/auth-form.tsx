'use client';

import { FormEvent, useState } from 'react';
import { CalendarCheck2, Eye, EyeOff, Send, ShieldCheck, Sparkles } from 'lucide-react';

import { t } from '../../lib/i18n';
import { ApiError, apiRequest, storeAuthSession, type AuthResponse } from '../../lib/api/client';
import { Button, Input } from '../../ui/primitives';

type AuthMode = 'login' | 'register';

type FieldErrors = Partial<Record<'email' | 'name' | 'password', string>>;

export function AuthForm({ mode }: { mode: AuthMode }) {
  const isRegister = mode === 'register';
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get('email') ?? '').trim();
    const password = String(formData.get('password') ?? '').trim();

    try {
      const auth = await apiRequest<AuthResponse>(isRegister ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: isRegister
          ? {
              email,
              password,
              name: String(formData.get('name') ?? '').trim()
            }
          : { email, password, rememberMe: formData.get('rememberMe') === 'on' }
      });

      setError(null);
      setFieldErrors({});
      storeAuthSession(auth);
      window.location.href = postAuthDestination();
    } catch (caught) {
      applyError(caught);
    } finally {
      setIsSubmitting(false);
    }
  }

  function clearErrorOnEdit() {
    if (error) setError(null);
  }

  function applyError(caught: unknown) {
    if (caught instanceof ApiError) {
      setError(caught.message);
      setFieldErrors(toFieldErrors(caught));
      return;
    }

    setError(t('auth.error.network'));
  }

  return (
    <div className="ms-auth-shell">
      <aside className="ms-auth-aside" aria-label="MaxSocial 产品概览">
        <div className="ms-auth-aside__brand">
          <img alt="MaxSocial" className="ms-auth-aside__icon" src="/maxsocial-icon.png" />
          <div>
            <strong>MaxSocial</strong>
            <span>Beta 1.0</span>
          </div>
        </div>

        <div className="ms-auth-aside__hero">
          <h2>面向商业创作者的内容运营操作系统</h2>
          <p>从选题灵感、成片制作、AI 封面到多平台自动发布与回执归档，在一个安静高效的工作台完成闭环。</p>
        </div>

        <ul className="ms-auth-aside__list">
          <li>
            <span className="ms-auth-aside__bullet" aria-hidden="true"><Sparkles /></span>
            <div>
              <strong>一站式创作与 AI 封面</strong>
              <small>按平台比例直接生成风格统一的成片封面与多版本文案</small>
            </div>
          </li>
          <li>
            <span className="ms-auth-aside__bullet" aria-hidden="true"><Send /></span>
            <div>
              <strong>桌面端隔离发布中心</strong>
              <small>独立账号会话、自动传片换封面、巡检纠偏与回执确认</small>
            </div>
          </li>
          <li>
            <span className="ms-auth-aside__bullet" aria-hidden="true"><CalendarCheck2 /></span>
            <div>
              <strong>全渠道排期与历史可溯</strong>
              <small>按作品、平台与日历视角清晰掌握每一条内容的发布进度</small>
            </div>
          </li>
        </ul>

        <div className="ms-auth-aside__footer">
          <ShieldCheck aria-hidden="true" />
          <span>工作区数据与平台账号会话严格隔离保存</span>
        </div>
      </aside>

      <div className="ms-auth-card">
        <div className="ms-auth-card__header">
          <p>{t(isRegister ? 'auth.register.eyebrow' : 'auth.login.eyebrow')}</p>
          <h1>{t(isRegister ? 'auth.register.title' : 'auth.login.title')}</h1>
          <span>{t(isRegister ? 'auth.register.description' : 'auth.login.description')}</span>
        </div>

        <form className="ms-auth-form" onChange={clearErrorOnEdit} onSubmit={handleSubmit}>
          {isRegister ? (
            <Input
              autoComplete="name"
              error={fieldErrors.name}
              label={t('auth.field.name')}
              name="name"
              placeholder="输入你的称呼或团队名"
              required
            />
          ) : null}

          <Input
            autoComplete="email"
            error={fieldErrors.email}
            label={t('auth.field.email')}
            name="email"
            placeholder="name@company.com"
            required
            type="email"
          />
          <div style={{ position: 'relative' }}>
            <Input
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              error={fieldErrors.password}
              label={t('auth.field.password')}
              minLength={isRegister ? 8 : 1}
              name="password"
              placeholder="输入登录密码"
              required
              style={{ paddingRight: '2.5rem' }}
              type={showPassword ? 'text' : 'password'}
            />
            <button
              type="button"
              aria-label={showPassword ? '隐藏密码' : '显示密码'}
              title={showPassword ? '隐藏密码' : '显示密码'}
              onClick={() => setShowPassword((current) => !current)}
              style={{
                position: 'absolute',
                right: '0.5rem',
                top: '2.05rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '2rem',
                height: '2rem',
                border: 0,
                background: 'transparent',
                color: 'var(--color-text-muted)',
                cursor: 'pointer'
              }}
            >
              {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>

          {!isRegister ? <label className="ms-auth-remember">
            <input type="checkbox" name="rememberMe" defaultChecked />
            <span>{t('auth.login.rememberMe')}</span>
          </label> : null}

          {error ? <p className="ms-auth-error" role="alert">{error}</p> : null}

          <div className="ms-auth-actions">
            <Button isLoading={isSubmitting} type="submit" variant="primary">
              {t(isRegister ? 'auth.register.submit' : 'auth.login.submit')}
            </Button>
          </div>
        </form>

        <p className="ms-auth-switch">
          {t(isRegister ? 'auth.register.switchLabel' : 'auth.login.switchLabel')}{' '}
          <a href={isRegister ? '/login' : '/register'}>
            {t(isRegister ? 'auth.register.switchAction' : 'auth.login.switchAction')}
          </a>
        </p>
      </div>
    </div>
  );
}

function postAuthDestination() {
  const next = new URLSearchParams(window.location.search).get('next');
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  const target = new URL(next, window.location.origin);
  if (target.origin !== window.location.origin || ['/login', '/register'].includes(target.pathname)) return '/';
  return target.href;
}

function toFieldErrors(error: ApiError): FieldErrors {
  const fieldErrors: FieldErrors = {};

  for (const issue of error.issues ?? []) {
    const key = issue.path as keyof FieldErrors;
    if (key in fieldErrors || !['email', 'name', 'password'].includes(key)) {
      continue;
    }

    fieldErrors[key] = issue.message;
  }

  return fieldErrors;
}
