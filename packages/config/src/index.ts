import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

function findEnvFile(startDir: string): string | undefined {
  let currentDir = startDir;

  while (true) {
    const candidate = join(currentDir, '.env');
    if (existsSync(candidate)) {
      return candidate;
    }

    const parentDir = dirname(currentDir);
    if (parentDir === currentDir) {
      return undefined;
    }
    currentDir = parentDir;
  }
}

const envFile = findEnvFile(process.cwd());
if (envFile) {
  loadDotenv({ path: envFile });
}

const integerPort = z.coerce.number().int().min(1).max(65535);

export const portDefaults = {
  web: 3000,
  api: 4000,
  workerHealth: 4100,
  postgres: 55432,
  redis: 56379
} as const;

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  WEB_PORT: integerPort.default(portDefaults.web),
  API_PORT: integerPort.default(portDefaults.api),
  WORKER_HEALTH_PORT: integerPort.default(portDefaults.workerHealth),
  POSTGRES_PORT: integerPort.default(portDefaults.postgres),
  REDIS_PORT: integerPort.default(portDefaults.redis),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().default(`redis://localhost:${portDefaults.redis}`),
  WEB_URL: z.string().url().default(`http://localhost:${portDefaults.web}`),
  API_URL: z.string().url().default(`http://localhost:${portDefaults.api}`)
});

export const publicWebEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().url().default(`http://localhost:${portDefaults.api}`)
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type PublicWebEnv = z.infer<typeof publicWebEnvSchema>;

export function loadServerEnv(input: NodeJS.ProcessEnv = process.env): ServerEnv {
  return serverEnvSchema.parse(input);
}

export function loadPublicWebEnv(input: NodeJS.ProcessEnv = process.env): PublicWebEnv {
  return publicWebEnvSchema.parse(input);
}
