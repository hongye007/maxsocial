'use client';

import { useRouter } from 'next/navigation';

import { useI18n } from '../src/lib/i18n/i18n-provider';
import type { Locale } from '../src/lib/i18n/messages';
import { Button } from '../src/ui/primitives';

const nextLocaleByLocale: Record<Locale, Locale> = {
  'zh-CN': 'en-US',
  'en-US': 'zh-CN'
};

export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const nextLocale = nextLocaleByLocale[locale];

  function handleLocaleChange(nextLocale: Locale) {
    setLocale(nextLocale);
    router.refresh();
  }

  return (
    <Button
      aria-label={t('language.label')}
      className={compact ? 'ms-theme-icon-button ms-language-icon-button' : 'ms-theme-icon-button ms-language-icon-button'}
      onClick={() => handleLocaleChange(nextLocale)}
      size="icon"
      title={nextLocale === 'zh-CN' ? t('language.zhCN') : t('language.enUS')}
      variant="ghost"
    >
      <LanguageIcon locale={locale} />
    </Button>
  );
}

function LanguageIcon({ locale }: { locale: Locale }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M4.5 5.5h8M8.5 3.5v2M10.5 5.5c-.8 3.8-2.9 6.8-6 8.7" />
      <path d="M5.8 8.5c1.1 2.2 2.9 4 5.2 5.2" />
      <path d="M14.5 19.5 18 10.5l3.5 9M15.7 16.5h4.6" />
      {locale === 'zh-CN' ? <path d="M3.5 20.5h8" /> : <path d="M13.5 20.5h8" />}
    </svg>
  );
}
