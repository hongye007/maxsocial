import type { DesktopRuntimeStatus } from '../../lib/desktop/client';

export type DesktopRuntimeConnectionAction = 'setup' | 'start' | 'wait' | 'switch';

export function desktopRuntimeConnectionAction(
  status: DesktopRuntimeStatus,
  target: { apiUrl: string; workspaceId: string }
): DesktopRuntimeConnectionAction {
  if (!status.configured) return 'setup';
  if (status.workspaceId !== target.workspaceId || apiOrigin(status.apiUrl) !== apiOrigin(target.apiUrl)) return 'switch';
  return status.running ? 'wait' : 'start';
}

export function runtimeUnavailableReason(blockers: string[], zh: boolean) {
  if (blockers.includes('no_runtime_registered')) {
    return zh ? '当前工作区还没有连接 Runtime。' : 'No Runtime is connected to this workspace.';
  }
  if (blockers.includes('no_online_runtime')) {
    return zh ? 'Runtime 已注册，但本机进程当前未运行。' : 'The Runtime is registered, but its local process is not running.';
  }
  if (blockers.includes('runtime_heartbeat_stale')) {
    return zh ? 'Runtime 心跳已过期，可能已经休眠或断开。' : 'The Runtime heartbeat expired after sleep or a connection loss.';
  }
  if (blockers.includes('missing_capability:project_copilot')) {
    return zh ? 'Runtime 在线，但没有可用的 AI 对话执行器。' : 'The Runtime is online but has no AI conversation executor.';
  }
  return zh ? '当前没有可执行 AI 对话的 Runtime。' : 'No Runtime is currently available for AI conversation.';
}

function apiOrigin(value?: string) {
  if (!value) return '';
  try {
    return new URL(value).origin;
  } catch {
    return value.replace(/\/$/, '');
  }
}
