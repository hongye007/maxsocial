import { appInfo } from '../../../src/lib/app-info';

export const dynamic = 'force-dynamic';
export function GET() {
  return Response.json(appInfo, { headers: { 'Cache-Control': 'no-store' } });
}
