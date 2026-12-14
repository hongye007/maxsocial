import { contextBridge, ipcRenderer } from 'electron';

import type { DesktopRuntimeSetupInput, MaxSocialDesktopApi, PublishingBrowserAccount, PublishingBrowserBounds, PublishingBrowserDraft } from '../shared/desktop-api';

const api: MaxSocialDesktopApi = {
  platform: 'macos',
  version: process.env.MAXSOCIAL_DESKTOP_VERSION || process.env.npm_package_version || '1.0.0-beta.28',
  updater: {
    status: () => ipcRenderer.invoke('updater:status'),
    check: (interactive?: boolean) => ipcRenderer.invoke('updater:check', Boolean(interactive)),
    install: () => ipcRenderer.invoke('updater:install')
  },
  runtime: {
    setup: (input: DesktopRuntimeSetupInput) => ipcRenderer.invoke('runtime:setup', input),
    start: () => ipcRenderer.invoke('runtime:start'),
    stop: () => ipcRenderer.invoke('runtime:stop'),
    restart: () => ipcRenderer.invoke('runtime:restart'),
    status: () => ipcRenderer.invoke('runtime:status'),
    logs: (lines?: number) => ipcRenderer.invoke('runtime:logs', lines)
  },
  publishingBrowser: {
    status: (account: PublishingBrowserAccount) => ipcRenderer.invoke('publishing-browser:status', account),
    open: (account: PublishingBrowserAccount, purpose: 'login' | 'publish', bounds?: PublishingBrowserBounds) => ipcRenderer.invoke('publishing-browser:open', account, purpose, bounds),
    confirm: (account: PublishingBrowserAccount) => ipcRenderer.invoke('publishing-browser:confirm', account),
    preparePublish: (account: PublishingBrowserAccount, draft: PublishingBrowserDraft, bounds?: PublishingBrowserBounds) => ipcRenderer.invoke('publishing-browser:prepare-publish', account, draft, bounds),
    retryPublish: (account: PublishingBrowserAccount) => ipcRenderer.invoke('publishing-browser:retry-publish', account),
    diagnosePublish: (account: PublishingBrowserAccount) => ipcRenderer.invoke('publishing-browser:diagnose-publish', account),
    setBounds: (account: PublishingBrowserAccount, bounds: PublishingBrowserBounds) => ipcRenderer.invoke('publishing-browser:set-bounds', account, bounds),
    close: (account: PublishingBrowserAccount) => ipcRenderer.invoke('publishing-browser:close', account)
  },
  materialCapture: {
    github: (url: string) => ipcRenderer.invoke('materials:capture-github', url),
    media: (url: string) => ipcRenderer.invoke('materials:capture-media', url)
  },
  localSettings: {
    proxy: () => ipcRenderer.invoke('local-settings:proxy'),
    setProxy: (value: string) => ipcRenderer.invoke('local-settings:set-proxy', value),
    storagePath: () => ipcRenderer.invoke('local-settings:storage-path'),
    chooseStoragePath: () => ipcRenderer.invoke('local-settings:choose-storage-path'),
    setStoragePath: (value: string) => ipcRenderer.invoke('local-settings:set-storage-path', value)
  }
};

function markDesktopDocument() {
  document.documentElement.dataset.maxsocialDesktop = 'macos';
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', markDesktopDocument, { once: true });
} else {
  markDesktopDocument();
}

contextBridge.exposeInMainWorld('maxsocialDesktop', api);

if (location.protocol === 'data:') {
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof HTMLButtonElement)) return;
    const action = event.target.dataset.startupAction;
    if (action === 'retry' || action === 'quit') ipcRenderer.send('startup:action', action);
  });
}
