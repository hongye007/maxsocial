import { readFileSync } from 'node:fs';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

const desktopPkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string };
const desktopVersion = desktopPkg.version ?? '0.0.0';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    define: {
      'process.env.MAXSOCIAL_DESKTOP_DEFAULT_WEB_URL': JSON.stringify(
        process.env.MAXSOCIAL_DESKTOP_WEB_URL ?? ''
      )
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    define: {
      'process.env.MAXSOCIAL_DESKTOP_VERSION': JSON.stringify(desktopVersion)
    },
    build: {
      rollupOptions: {
        output: {
          entryFileNames: '[name].cjs',
          format: 'cjs'
        }
      }
    }
  }
});
