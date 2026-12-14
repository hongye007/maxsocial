'use client';

import { Fragment, createContext, useContext, useEffect, useMemo, useState } from 'react';

import {
  defaultLocale,
  isLocale,
  localeCookieName,
  localeStorageKey,
  setRuntimeLocale,
  t as translate
} from '.';
import type { Locale, MessageKey } from './messages';

type I18nContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey) => string;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  children,
  initialLocale = defaultLocale
}: {
  children: React.ReactNode;
  initialLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    setRuntimeLocale(initialLocale);
    return initialLocale;
  });

  useEffect(() => {
    const storedLocale = window.localStorage.getItem(localeStorageKey);
    const nextLocale = isLocale(storedLocale) ? storedLocale : initialLocale;

    setRuntimeLocale(nextLocale);
    setLocaleState(nextLocale);
    document.documentElement.lang = nextLocale;
    document.cookie = `${localeCookieName}=${nextLocale}; path=/; max-age=31536000; SameSite=Lax`;
  }, [initialLocale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale(nextLocale) {
        setRuntimeLocale(nextLocale);
        setLocaleState(nextLocale);
        window.localStorage.setItem(localeStorageKey, nextLocale);
        document.documentElement.lang = nextLocale;
        document.cookie = `${localeCookieName}=${nextLocale}; path=/; max-age=31536000; SameSite=Lax`;
      },
      t(key) {
        return translate(key, locale);
      }
    }),
    [locale]
  );

  return (
    <I18nContext.Provider value={value}>
      <Fragment key={locale}>{children}</Fragment>
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const context = useContext(I18nContext);

  if (!context) {
    throw new Error('useI18n must be used within I18nProvider');
  }

  return context;
}
