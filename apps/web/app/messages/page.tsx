import { MessagesPage } from '../../src/features/messages/messages-page';
import { AppShell } from '../../src/ui/patterns';

export default function MessagesRoutePage() {
  return (
    <AppShell activeHref="/messages">
      <MessagesPage />
    </AppShell>
  );
}
