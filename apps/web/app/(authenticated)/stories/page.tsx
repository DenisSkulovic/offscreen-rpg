import { requireUser } from '@/src/server/session';

export default async function StoriesPage() {
  await requireUser();
  return (
    <main>
      <h1>Stories</h1>
      <p className="placeholder">Story list will live here.</p>
    </main>
  );
}