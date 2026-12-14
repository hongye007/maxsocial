import Script from 'next/script';

const themeScript = `
(() => {
  try {
    const stored = window.localStorage.getItem('maxsocial-theme');
    const theme = stored === 'light' || stored === 'dark' ? stored : 'light';
    document.documentElement.dataset.theme = theme;
  } catch {
    document.documentElement.dataset.theme = 'light';
  }
})();
`;

export function ThemeScript() {
  return <Script id="maxsocial-theme-script" strategy="beforeInteractive">{themeScript}</Script>;
}
