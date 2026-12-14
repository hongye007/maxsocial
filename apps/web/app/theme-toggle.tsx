'use client';

import { useTheme, type ThemeMode } from '../src/design/themes/theme-provider';
import { t } from '../src/lib/i18n';
import { useI18n } from '../src/lib/i18n/i18n-provider';
import type { Locale } from '../src/lib/i18n/messages';
import { Button } from '../src/ui/primitives';

const themes: ThemeMode[] = ['light', 'dark'];

export function ThemeToggle({ compact = true, locale }: { compact?: boolean; locale?: Locale }) {
  const { setTheme, theme } = useTheme();
  const { locale: contextLocale } = useI18n();
  const resolvedLocale = locale ?? contextLocale;
  const resolvedTheme = theme === 'light' ? 'light' : 'dark';
  const currentIndex = themes.indexOf(resolvedTheme);
  const nextTheme = themes[(currentIndex + 1) % themes.length];

  if (compact) {
    return (
      <Button
        aria-label={t(`theme.${nextTheme}`, resolvedLocale)}
        className="ms-theme-icon-button"
        onClick={() => setTheme(nextTheme)}
        size="icon"
        title={t(`theme.${nextTheme}`, resolvedLocale)}
        variant="ghost"
      >
        <ThemeModeIcon mode={resolvedTheme} />
      </Button>
    );
  }

  return (
    <div className="ms-theme-toggle" aria-label={t('theme.label', resolvedLocale)} role="group">
      {themes.map((item) => (
        <Button
          aria-pressed={theme === item}
          key={item}
          onClick={() => setTheme(item)}
          size="sm"
          variant={theme === item ? 'secondary' : 'ghost'}
        >
          {t(`theme.${item}`, resolvedLocale)}
        </Button>
      ))}
    </div>
  );
}

function ThemeModeIcon({ mode }: { mode: ThemeMode }) {
  if (mode === 'dark') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="3.5" />
        <path d="M12 3.5v2M12 18.5v2M5.6 5.6 7 7M17 17l1.4 1.4M3.5 12h2M18.5 12h2M5.6 18.4 7 17M17 7l1.4-1.4" />
      </svg>
    );
  }

  if (mode === 'light') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M19 15.6A7.5 7.5 0 0 1 8.4 5 7.8 7.8 0 1 0 19 15.6Z" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="7.5" />
      <path d="M12 4.5v15" />
    </svg>
  );
}
