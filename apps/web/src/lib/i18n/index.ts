import { type Locale, type MessageKey, messages } from './messages';

export const defaultLocale: Locale = 'zh-CN';
export const localeCookieName = 'maxsocial-locale';
export const localeStorageKey = 'maxsocial-locale';

let runtimeLocale: Locale = defaultLocale;

export function isLocale(value: string | null | undefined): value is Locale {
  return value === 'zh-CN' || value === 'en-US';
}

export function getRuntimeLocale() {
  return runtimeLocale;
}

export function setRuntimeLocale(locale: Locale) {
  runtimeLocale = locale;
}

export function t(key: MessageKey, locale: Locale = getRuntimeLocale()) {
  return messages[locale][key] ?? messages[defaultLocale][key];
}

export type { Locale, MessageKey };
