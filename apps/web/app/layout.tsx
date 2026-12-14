import '../src/lib/environment/environment.css';
import type { Metadata } from 'next';

import { ThemeProvider } from '../src/design/themes/theme-provider';
import { ThemeScript } from '../src/design/themes/theme-script';
import { I18nProvider } from '../src/lib/i18n/i18n-provider';
import { getRequestLocale } from '../src/lib/i18n/server';

import { EnvironmentProvider } from '../src/lib/environment/environment-provider';
import { resolveEnvironment } from '../src/lib/environment/environment-model';
import { WorkspaceAssistantProvider } from '../src/features/workspace-assistant/workspace-assistant';
import { AppUpdateProvider } from '../src/features/settings/app-update-provider';
import './globals.css';

export const metadata: Metadata = {
  title: 'MaxSocial',
  description: '商业化社交内容运营系统'
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const locale = await getRequestLocale();

  return (
    <html lang={locale} data-theme="light" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{if(window.maxsocialDesktop){document.documentElement.dataset.maxsocialDesktop=window.maxsocialDesktop.platform||'macos';if(sessionStorage.getItem('maxsocial-desktop-sidebar')==='collapsed'){document.documentElement.dataset.maxsocialDesktopSidebar='collapsed';}}var p=location.pathname;if(p!=='/login'&&p!=='/register'&&!localStorage.getItem('maxsocial.authToken')){document.documentElement.style.visibility='hidden';location.replace('/login');}}catch(e){}})();"
          }}
        />
      </head>
      <body suppressHydrationWarning>
        <ThemeScript />
        <I18nProvider initialLocale={locale}>
          <ThemeProvider>
            <EnvironmentProvider chrome={false} environment={resolveEnvironment(process.env.MAXSOCIAL_DISPLAY_ENV, process.env.NODE_ENV)}>
              <AppUpdateProvider><WorkspaceAssistantProvider>{children}</WorkspaceAssistantProvider></AppUpdateProvider>
            </EnvironmentProvider>
          </ThemeProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
