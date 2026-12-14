import { ReleaseWorkspace } from '../../src/features/publishing/release-workspace';
import { AppShell } from '../../src/ui/patterns';

export default function AnalyticsRoutePage() {
  return <AppShell activeHref="/analytics"><ReleaseWorkspace mode="analytics" /></AppShell>;
}
