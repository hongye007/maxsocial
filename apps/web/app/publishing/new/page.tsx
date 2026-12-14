import { ExternalPublishingPage } from '../../../src/features/publishing/external-publishing-page';
import { t } from '../../../src/lib/i18n';
import { AppShell } from '../../../src/ui/patterns';

export default function NewPublishingRoute() {
  return (
    <AppShell activeHref="/publishing" breadcrumbRootHref="/publishing"
      breadcrumbRootLabel={t('publishing.workspace.title')}
      breadcrumbCurrentLabel={t('publishing.external.new')}>
      <ExternalPublishingPage />
    </AppShell>
  );
}
