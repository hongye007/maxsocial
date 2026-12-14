import { Suspense } from 'react';
import { PublishingCenterPage } from '../../src/features/publishing/publishing-center-page';
import { t } from '../../src/lib/i18n';
import { AppShell } from '../../src/ui/patterns';

export default function PublishingRoutePage() {
  return (
    <AppShell
      activeHref="/publishing"
      breadcrumbRootHref="/publishing"
      breadcrumbRootLabel={t('publishing.workspace.title')}
      breadcrumbCurrentLabel={t('publishing.workspace.title')}
    >
      <Suspense fallback={null}>
        <PublishingCenterPage initialView="workspace" />
      </Suspense>
    </AppShell>
  );
}
