'use client';

export type DesktopRuntimeStatus = {
  configured: boolean;
  running: boolean;
  pid: number | null;
  runtimeId?: string;
  workspaceId?: string;
  name?: string;
  apiUrl?: string;
  startedAt?: string;
  providers: Array<{
    providerId: string;
    configured: boolean;
    binaryPath?: string;
    version?: string;
  }>;
};

export type PublishingBrowserPlatform =
  | 'youtube'
  | 'douyin'
  | 'xiaohongshu'
  | 'tiktok'
  | 'x'
  | 'facebook'
  | 'wechat_channels';
export type PublishingBrowserPhase =
  | 'idle'
  | 'opening'
  | 'login_required'
  | 'resuming'
  | 'attaching_video'
  | 'filling_caption'
  | 'uploading_cover'
  | 'submitting'
  | 'ready_to_publish'
  | 'published'
  | 'error';
export type PublishingBrowserStepState = 'pending' | 'running' | 'done' | 'skipped' | 'failed';
export type PublishingBrowserSteps = {
  video: PublishingBrowserStepState;
  caption: PublishingBrowserStepState;
  cover: PublishingBrowserStepState;
  submit: PublishingBrowserStepState;
  receipt: PublishingBrowserStepState;
};
export type PublishingBrowserSnapshot = {
  dataUrl: string;
  capturedAt: string;
  url?: string;
  summary?: string;
};
export type PublishingBrowserAccount = { workspaceId: string; channelId: string; platform: PublishingBrowserPlatform };
export type PublishingBrowserVisionDiagnosis = {
  diagnosis: string;
  action: 'click_element' | 'dismiss_popup' | 'wait_upload' | 'retry_step' | 'already_published' | 'need_human';
  elementIndex?: number;
  reason?: string;
  humanGuidance?: string;
  model: string;
  diagnosedAt: string;
};
export type PublishingBrowserStatus = {
  state: 'not_opened' | 'login_pending' | 'confirmed';
  capturedUrl?: string;
  isOpen?: boolean;
  phase?: PublishingBrowserPhase;
  statusMessage?: string;
  issue?: string;
  steps?: PublishingBrowserSteps;
  snapshot?: PublishingBrowserSnapshot;
  visionDiagnosis?: PublishingBrowserVisionDiagnosis;
  retryCount?: number;
  maxRetries?: number;
  lastCheckedAt?: string;
};
export type PublishingBrowserBounds = { x: number; y: number; width: number; height: number; visible: boolean; zoomFactor?: number };
export type PublishingBrowserDraft = {
  title?: string;
  body?: string;
  videoUrl?: string;
  coverUrl?: string;
  coverFilename?: string;
  autoSubmit?: boolean;
  apiBaseUrl?: string;
  authToken?: string;
  filename?: string;
};
export type PublishingBrowserPrepareResult = {
  state: PublishingBrowserStatus['state'];
  prefilled: {
    videoAttached: boolean;
    captionFilled: boolean;
    coverUploaded?: boolean;
    submitted?: boolean;
  };
  message: string;
};

export type DesktopMediaCaptureResult = {
  ok: boolean;
  platform: 'douyin' | 'tiktok' | 'youtube' | 'xiaohongshu' | 'wechat_channels' | 'kuaishou' | 'web';
  title: string;
  sourceUrl: string;
  videoUrl: string | null;
  coverUrl: string | null;
  filename: string;
  videoBytes?: Uint8Array;
  videoContentType?: string;
  coverBytes?: Uint8Array;
  coverContentType?: string;
  error?: string;
};

export type MaxSocialDesktopApi = {
  platform: 'macos';
  version: string;
  runtime: {
    setup(input: {
      workspaceId: string;
      sessionToken: string;
      apiUrl: string;
      name?: string;
    }): Promise<{ ok: boolean; message: string; status?: DesktopRuntimeStatus }>;
    start(): Promise<{ ok: boolean; message: string; status?: DesktopRuntimeStatus }>;
    stop(): Promise<{ ok: boolean; message: string; status?: DesktopRuntimeStatus }>;
    restart(): Promise<{ ok: boolean; message: string; status?: DesktopRuntimeStatus }>;
    status(): Promise<DesktopRuntimeStatus>;
    logs(lines?: number): Promise<string>;
  };
  publishingBrowser?: {
    status(account: PublishingBrowserAccount): Promise<PublishingBrowserStatus>;
    open(account: PublishingBrowserAccount, purpose: 'login' | 'publish', bounds?: PublishingBrowserBounds): Promise<PublishingBrowserStatus>;
    confirm(account: PublishingBrowserAccount): Promise<PublishingBrowserStatus>;
    preparePublish?(account: PublishingBrowserAccount, draft: PublishingBrowserDraft, bounds?: PublishingBrowserBounds): Promise<PublishingBrowserPrepareResult>;
    retryPublish?(account: PublishingBrowserAccount): Promise<PublishingBrowserPrepareResult>;
    diagnosePublish?(account: PublishingBrowserAccount): Promise<{ ok: boolean; message: string; diagnosis?: PublishingBrowserVisionDiagnosis }>;
    setBounds?(account: PublishingBrowserAccount, bounds: PublishingBrowserBounds): Promise<void>;
    close?(account: PublishingBrowserAccount): Promise<void>;
  };
  materialCapture?: {
    github(url: string): Promise<{ url: string; filename: string; png: string }>;
    media?(url: string): Promise<DesktopMediaCaptureResult>;
  };
  localSettings: {
    proxy(): Promise<{ value: string; source: 'app' | 'system' | 'none' }>;
    setProxy(value: string): Promise<{ configured: boolean }>;
    storagePath(): Promise<{ value: string; source?: 'configured' | 'legacy' | 'default' } | null>;
    chooseStoragePath(): Promise<{ value: string | null }>;
    setStoragePath(value: string): Promise<{ value: string; source?: 'configured' | 'legacy' | 'default' }>;
  };
};

declare global {
  interface Window {
    maxsocialDesktop?: MaxSocialDesktopApi;
  }
}

export function getMaxSocialDesktop() {
  if (typeof window === 'undefined') return null;
  return window.maxsocialDesktop ?? null;
}

export function isPublishingBrowserPlatform(platform: string): platform is PublishingBrowserPlatform {
  return platform === 'youtube'
    || platform === 'douyin'
    || platform === 'xiaohongshu'
    || platform === 'tiktok'
    || platform === 'x'
    || platform === 'facebook'
    || platform === 'wechat_channels';
}
