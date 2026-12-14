import type { HTMLAttributes } from 'react';

import { cn } from '../../lib/utils';

type PanelTone = 'default' | 'muted';

export type PanelProps = HTMLAttributes<HTMLElement> & {
  as?: 'article' | 'aside' | 'div' | 'section';
  tone?: PanelTone;
};

export function Panel({
  as: Component = 'section',
  className,
  tone = 'default',
  ...props
}: PanelProps) {
  return <Component className={cn('ms-panel', `ms-panel--${tone}`, className)} {...props} />;
}
