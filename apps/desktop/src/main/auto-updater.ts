import { app, BrowserWindow, dialog } from 'electron';
import updaterPkg from 'electron-updater';
import type { DesktopUpdateStatus } from '../shared/desktop-api';

const { autoUpdater } = updaterPkg;

const DEFAULT_UPDATE_FEED_URL = 'https://common-public.cn-nb2.rains3.com/maxsocial/downloads';
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours

export class DesktopAutoUpdater {
  private status: DesktopUpdateStatus = {
    state: 'idle',
    currentVersion: app.getVersion(),
    availableVersion: null,
    downloadPercent: null,
    message: null
  };
  private started = false;
  private interactiveCheck = false;
  private promptOpen = false;
  private intervalTimer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private readonly getWindow: () => BrowserWindow | null;

  constructor(getWindow: () => BrowserWindow | null) {
    this.getWindow = getWindow;
  }

  getStatus(): DesktopUpdateStatus {
    return { ...this.status };
  }

  start(): void {
    if (this.started || !app.isPackaged) return;
    this.started = true;

    const feedUrl = (process.env.MAXSOCIAL_DESKTOP_UPDATE_URL || DEFAULT_UPDATE_FEED_URL).trim().replace(/\/+$/u, '');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.setFeedURL({
      provider: 'generic',
      url: feedUrl
    });

    autoUpdater.on('checking-for-update', () => {
      this.status = {
        ...this.status,
        state: 'checking',
        message: '正在检查新版本…'
      };
    });

    autoUpdater.on('update-available', (info) => {
      this.status = {
        ...this.status,
        state: 'available',
        availableVersion: info.version,
        downloadPercent: 0,
        message: `发现新版本 v${info.version}，正在后台下载…`
      };
      if (this.interactiveCheck) {
        this.interactiveCheck = false;
        void this.showDialog({
          type: 'info',
          title: '发现新版本',
          message: `发现 MaxSocial 新版本 v${info.version}`,
          detail: '正在后台自动下载增量更新包，下载完成后会提示你一键重启安装。'
        });
      }
    });

    autoUpdater.on('download-progress', (progress) => {
      const percent = Math.max(0, Math.min(100, Math.round(progress.percent)));
      this.status = {
        ...this.status,
        state: 'downloading',
        downloadPercent: percent,
        message: `正在下载新版本（${percent}%）…`
      };
    });

    autoUpdater.on('update-not-available', () => {
      this.status = {
        ...this.status,
        state: 'not-available',
        availableVersion: null,
        downloadPercent: null,
        message: `当前已是最新版本 v${app.getVersion()}`
      };
      if (this.interactiveCheck) {
        this.interactiveCheck = false;
        void this.showDialog({
          type: 'info',
          title: '已是最新版本',
          message: `当前 MaxSocial (v${app.getVersion()}) 已是最新版本。`
        });
      }
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.status = {
        ...this.status,
        state: 'downloaded',
        availableVersion: info.version,
        downloadPercent: 100,
        message: `新版本 v${info.version} 已下载完成，重启后生效`
      };
      this.interactiveCheck = false;
      void this.promptRestartToInstall(info.version);
    });

    autoUpdater.on('error', (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      this.status = {
        ...this.status,
        state: 'error',
        message: msg
      };
      if (this.interactiveCheck) {
        this.interactiveCheck = false;
        void this.showDialog({
          type: 'warning',
          title: '检查更新失败',
          message: '暂时无法连接到更新服务器，请稍后再试。',
          detail: msg.slice(0, 240)
        });
      }
    });

    this.startupTimer = setTimeout(() => {
      void this.checkForUpdates(false);
    }, 5000);
    this.intervalTimer = setInterval(() => {
      void this.checkForUpdates(false);
    }, CHECK_INTERVAL_MS);
  }

  stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  async checkForUpdates(interactive: boolean): Promise<DesktopUpdateStatus> {
    if (!app.isPackaged) {
      const devStatus: DesktopUpdateStatus = {
        state: 'not-available',
        currentVersion: app.getVersion(),
        availableVersion: null,
        downloadPercent: null,
        message: '开发模式下不执行自动更新检查。'
      };
      if (interactive) {
        await this.showDialog({
          type: 'info',
          title: '检查更新',
          message: devStatus.message ?? ''
        });
      }
      return devStatus;
    }

    if (this.status.state === 'downloaded' && this.status.availableVersion) {
      if (interactive) {
        await this.promptRestartToInstall(this.status.availableVersion);
      }
      return this.getStatus();
    }

    if (interactive) {
      this.interactiveCheck = true;
    }

    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.status = { ...this.status, state: 'error', message: msg };
      if (this.interactiveCheck) {
        this.interactiveCheck = false;
        await this.showDialog({
          type: 'warning',
          title: '检查更新失败',
          message: '暂时无法连接到更新服务器，请稍后再试。',
          detail: msg.slice(0, 240)
        });
      }
    }
    return this.getStatus();
  }

  quitAndInstall(): void {
    if (this.status.state !== 'downloaded') return;
    autoUpdater.quitAndInstall(false, true);
  }

  private async showDialog(options: Electron.MessageBoxOptions) {
    const win = this.getWindow();
    return win && !win.isDestroyed() ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
  }

  private async promptRestartToInstall(version: string) {
    if (this.promptOpen) return;
    this.promptOpen = true;
    try {
      const result = await this.showDialog({
        type: 'info',
        title: 'MaxSocial 新版本已就绪',
        message: `发现新版本 v${version}，已自动下载完成。`,
        detail: '点击「立即重启并更新」即可自动完成升级；选择「稍后」将在下次退出应用时自动安装。',
        buttons: ['立即重启并更新', '稍后'],
        defaultId: 0,
        cancelId: 1
      });
      if (result.response === 0) {
        autoUpdater.quitAndInstall(false, true);
      }
    } finally {
      this.promptOpen = false;
    }
  }
}
