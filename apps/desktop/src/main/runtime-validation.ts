import type { DesktopRuntimeSetupInput } from '../shared/desktop-api';

export function validateSetupInput(input: DesktopRuntimeSetupInput) {
  if (!input.workspaceId || input.workspaceId.length > 128) throw new Error('Workspace ID 无效。');
  if (!input.sessionToken || input.sessionToken.length > 4096) throw new Error('登录凭证无效，请重新登录。');
  const apiUrl = new URL(input.apiUrl);
  if (!['http:', 'https:'].includes(apiUrl.protocol)) throw new Error('API 地址必须使用 HTTP 或 HTTPS。');
  if (input.name && input.name.length > 120) throw new Error('Runtime 名称过长。');
}

export function redactSensitiveText(value: string) {
  return value
    .replace(/(--(?:user-)?token(?:=|\s+))["']?[^\s"']+/gi, '$1<redacted>')
    .replace(/\b(mrt|msu)_[A-Za-z0-9._-]+\b/g, '<redacted-token>');
}
