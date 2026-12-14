import { redirect } from 'next/navigation';

export default function LogsRoutePage() {
  redirect('/settings#system-logs');
}
