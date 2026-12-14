import { appendFileSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { RuntimeLogger } from './runtime-runner.js';

export type RuntimeLogLevel = 'info' | 'error';

export interface RuntimeLogEntry {
  timestamp: string;
  level: RuntimeLogLevel;
  message: string;
}

export class RuntimeFileLogger implements RuntimeLogger {
  constructor(
    private readonly logPath: string,
    private readonly mirror: RuntimeLogger | null = console
  ) {}

  log(message: string): void {
    this.write('info', message);
    this.mirror?.log(message);
  }

  error(message: string): void {
    this.write('error', message);
    this.mirror?.error(message);
  }

  private write(level: RuntimeLogLevel, message: string): void {
    mkdirSync(dirname(this.logPath), { recursive: true, mode: 0o700 });
    const entry: RuntimeLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message
    };
    appendFileSync(this.logPath, `${JSON.stringify(entry)}\n`, {
      encoding: 'utf8',
      mode: 0o600
    });
  }
}

export async function readRuntimeLogTail(logPath: string, lines: number): Promise<string> {
  try {
    const raw = await readFile(logPath, 'utf8');
    const normalizedLineCount = Math.max(0, Math.floor(lines));
    if (normalizedLineCount === 0) {
      return '';
    }

    return raw
      .trimEnd()
      .split('\n')
      .slice(-normalizedLineCount)
      .join('\n');
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return '';
    }
    throw error;
  }
}
