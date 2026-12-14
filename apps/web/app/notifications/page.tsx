import { NotificationsPage } from '../../src/features/notifications/notifications-page';
import { AppShell } from '../../src/ui/patterns';

export default function NotificationsRoutePage() {
  return (
    <AppShell activeHref="/messages">
      <NotificationsPage />
    </AppShell>
  );
}
