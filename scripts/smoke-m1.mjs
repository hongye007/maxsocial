import { access } from 'node:fs/promises';

const requiredPaths = [
  'apps/web/package.json',
  'apps/api/package.json',
  'apps/worker/package.json',
  'packages/db/prisma/schema.prisma',
  'packages/shared/package.json',
  'packages/config/package.json',
  'docker-compose.yml',
  '.env.example'
];

for (const path of requiredPaths) {
  await access(path);
  console.log(`ok ${path}`);
}

console.log('\nM1 static smoke passed.');
console.log('For live health checks, start infrastructure and services, then run: pnpm smoke:health');
