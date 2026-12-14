'use client';

import type { ReactNode } from 'react';

import { CreatorShell } from '../../features/creator-ui/creator-shell';
import type { Locale } from '../../lib/i18n/messages';

export type AppShellProps = {
  children: ReactNode;
  activeHref?: string;
  breadcrumbCurrentLabel?: string;
  breadcrumbRootHref?: string;
  breadcrumbRootLabel?: string;
  locale?: Locale;
  navItems?: Array<{ href: string; label: string; icon?: string; isActive?: boolean }>;
  rightPanel?: ReactNode;
  topbarActions?: ReactNode;
  workspaceName?: string;
};

// Creator Workspace is the single production shell. Legacy props remain compatible while routes migrate.
export function AppShell({ children, activeHref, topbarActions, rightPanel }: AppShellProps) {
  return (
    <CreatorShell activeHref={activeHref} topbarActions={topbarActions} rightPanel={rightPanel}>
      {children}
    </CreatorShell>
  );
}
