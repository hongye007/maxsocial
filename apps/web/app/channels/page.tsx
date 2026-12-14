import { redirect } from 'next/navigation';

// Retired standalone page; kept as a redirect for old links and bookmarks.
export default function RetiredRoutePage() {
  redirect('/settings#channels');
}
