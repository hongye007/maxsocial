'use client';

import type { ReactNode } from 'react';
import { Badge } from '../../ui/primitives';
import { cn } from '../../lib/utils';
import type { StepVisualStatus } from './motion-pipeline';

export type StepCardProps = {
  id?: string;
  stepNumber: string;
  title: string;
  subtitle?: string;
  status: StepVisualStatus;
  statusLabel?: string;
  headerActions?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
};

const STATUS_TONE: Record<StepVisualStatus, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  pending: 'neutral',
  ready: 'info',
  skipped: 'neutral',
  stale: 'warning',
  running: 'info',
  done: 'success',
  error: 'danger'
};

/**
 * Shared artifact pipeline step card reused across Motion, Sheet, and Upscale workflows.
 * Calm surface, clear step number, semantic status badge, and flat interior (no nested cards).
 */
export function StepCard({
  id,
  stepNumber,
  title,
  subtitle,
  status,
  statusLabel,
  headerActions,
  footer,
  children,
  className
}: StepCardProps) {
  return (
    <section id={id} className={cn('tb-step-card', `tb-step-card--${status}`, className)}>
      <header className="tb-step-card__header">
        <div className="tb-step-card__heading">
          <span className="tb-step-card__num" aria-hidden="true">
            {stepNumber}
          </span>
          <div className="tb-step-card__titles">
            <div className="tb-step-card__title-row">
              <h2 className="tb-step-card__title">{title}</h2>
              {statusLabel ? <Badge tone={STATUS_TONE[status]}>{statusLabel}</Badge> : null}
            </div>
            {subtitle ? <p className="tb-step-card__subtitle">{subtitle}</p> : null}
          </div>
        </div>
        {headerActions ? <div className="tb-step-card__actions">{headerActions}</div> : null}
      </header>
      {children ? <div className="tb-step-card__body">{children}</div> : null}
      {footer ? <footer className="tb-step-card__footer">{footer}</footer> : null}
    </section>
  );
}
