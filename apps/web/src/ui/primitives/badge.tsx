import type { HTMLAttributes } from 'react';

import { cn } from '../../lib/utils';

type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: BadgeTone;
};

export function Badge({ className, tone = 'neutral', ...props }: BadgeProps) {
  return <span className={cn('ms-badge', `ms-badge--${tone}`, className)} {...props} />;
}
