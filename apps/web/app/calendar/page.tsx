import { Suspense } from 'react';
import { PublishingCenterPage } from '../../src/features/publishing/publishing-center-page';
import { t } from '../../src/lib/i18n';
import { AppShell } from '../../src/ui/patterns';

export default function CalendarRoutePage() {
  return (
    <AppShell
      activeHref="/publishing"
      breadcrumbCurrentLabel={t('calendar.header.title')}
      breadcrumbRootHref="/publishing"
      breadcrumbRootLabel={t('nav.calendar')}
    >
      <Suspense fallback={null}>
        <PublishingCenterPage initialView="calendar" />
      </Suspense>
    </AppShell>
  );
}
