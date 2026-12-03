import { requireUser } from '@/src/server/session';

export default async function LibraryPage() {
  await requireUser();
  return (
    <main>
      <h1>Library</h1>
      <p className="placeholder">Your library will live here.</p>
    </main>
  );
}