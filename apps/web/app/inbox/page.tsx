import { redirect } from 'next/navigation';

export default async function Page({ searchParams }: { searchParams: Promise<{ new?: string | string[] }> }) {
  const params = await searchParams;
  redirect(params.new === '1' ? '/discovery?new=1' : '/discovery');
}
