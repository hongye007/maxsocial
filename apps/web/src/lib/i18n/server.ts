import { cookies } from 'next/headers';

import { defaultLocale, isLocale, localeCookieName, setRuntimeLocale } from '.';
import type { Locale } from './messages';

export async function getRequestLocale(): Promise<Locale> {
  const cookieStore = await cookies();
  const storedLocale = cookieStore.get(localeCookieName)?.value;
  const locale = isLocale(storedLocale) ? storedLocale : defaultLocale;

  setRuntimeLocale(locale);

  return locale;
}
