import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const defaultLaunchAgentLabel = 'com.maxsocial.runtime';

export interface LaunchAgentPlistInput {
  label?: string;
  programArguments: string[];
  environment?: Record<string, string | undefined>;
  workingDirectory?: string;
  runAtLoad?: boolean;
  keepAlive?: boolean;
  standardOutPath?: string;
  standardErrorPath?: string;
}

export interface LaunchAgentStatus {
  installed: boolean;
  plistPath: string;
}

export function resolveLaunchAgentsDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MAXSOCIAL_LAUNCH_AGENTS_DIR) {
    return resolve(env.MAXSOCIAL_LAUNCH_AGENTS_DIR);
  }

  return join(homedir(), 'Library', 'LaunchAgents');
}

export function getLaunchAgentPlistPath(
  label = defaultLaunchAgentLabel,
  env: NodeJS.ProcessEnv = process.env
): string {
  validateLaunchAgentLabel(label);
  return join(resolveLaunchAgentsDir(env), `${label}.plist`);
}

export function buildLaunchAgentPlist(input: LaunchAgentPlistInput): string {
  const label = input.label ?? defaultLaunchAgentLabel;
  validateLaunchAgentLabel(label);

  if (input.programArguments.length === 0) {
    throw new Error('LaunchAgent ProgramArguments cannot be empty.');
  }

  const environment = Object.entries(input.environment ?? {})
    .filter(([, value]) => typeof value === 'string' && value.length > 0)
    .sort(([left], [right]) => left.localeCompare(right));

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${escapePlistString(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    ...input.programArguments.map((argument) => `    <string>${escapePlistString(argument)}</string>`),
    '  </array>',
    '  <key>RunAtLoad</key>',
    `  ${plistBoolean(input.runAtLoad ?? true)}`,
    '  <key>KeepAlive</key>',
    `  ${plistBoolean(input.keepAlive ?? true)}`
  ];

  if (environment.length > 0) {
    lines.push('  <key>EnvironmentVariables</key>', '  <dict>');
    for (const [key, value] of environment) {
      lines.push(`    <key>${escapePlistString(key)}</key>`);
      lines.push(`    <string>${escapePlistString(value ?? '')}</string>`);
    }
    lines.push('  </dict>');
  }

  if (input.workingDirectory) {
    lines.push('  <key>WorkingDirectory</key>', `  <string>${escapePlistString(input.workingDirectory)}</string>`);
  }

  if (input.standardOutPath) {
    lines.push('  <key>StandardOutPath</key>');
    lines.push(`  <string>${escapePlistString(input.standardOutPath)}</string>`);
  }

  if (input.standardErrorPath) {
    lines.push('  <key>StandardErrorPath</key>');
    lines.push(`  <string>${escapePlistString(input.standardErrorPath)}</string>`);
  }

  lines.push('</dict>', '</plist>', '');
  return lines.join('\n');
}

export async function installLaunchAgentPlist(plistPath: string, content: string): Promise<void> {
  await mkdir(dirname(plistPath), { recursive: true, mode: 0o700 });
  await writeFile(plistPath, content, { mode: 0o644 });
}

export async function readLaunchAgentStatus(plistPath: string): Promise<LaunchAgentStatus> {
  try {
    await access(plistPath);
    return { installed: true, plistPath };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return { installed: false, plistPath };
    }
    throw error;
  }
}

export async function uninstallLaunchAgentPlist(plistPath: string): Promise<void> {
  await rm(plistPath, { force: true });
}

function validateLaunchAgentLabel(label: string): void {
  if (!label) {
    throw new Error('LaunchAgent label cannot be empty.');
  }

  if (label.includes('/') || label.includes('\0')) {
    throw new Error('LaunchAgent label cannot include path separators.');
  }
}

function escapePlistString(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function plistBoolean(value: boolean): string {
  return value ? '<true/>' : '<false/>';
}
