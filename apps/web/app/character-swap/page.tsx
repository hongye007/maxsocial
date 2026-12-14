import '../../src/features/character-swap/toolbox.css';
import { CharacterSwapPage } from '../../src/features/character-swap/character-swap-page';
import { AppShell } from '../../src/ui/patterns';

export default function Page() {
  return (
    <AppShell activeHref="/character-swap">
      <CharacterSwapPage />
    </AppShell>
  );
}
